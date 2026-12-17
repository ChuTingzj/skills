import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { countLines, sanitize } from "./sanitize.js";
import { buildSummary } from "./summary.js";
import { shouldSpill, storeOutput } from "./store.js";
import { searchOutputs } from "./search.js";
import { readOutputLines } from "./read.js";
import { SPILL_BYTE_THRESHOLD, SPILL_LINE_THRESHOLD } from "./constants.js";

const tmp = mkdtempSync(join(tmpdir(), "agent-output-"));
const dbPath = join(tmp, "outputs.db");
const sessionId = "test-session";

after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

describe("sanitize", () => {
  it("strips ANSI and redacts secrets", () => {
    const raw = "\u001b[31merror\u001b[0m Bearer tokensecret123 password=hunter2";
    const { text } = sanitize(raw);
    assert.equal(text.includes("\u001b"), false);
    assert.match(text, /\[REDACTED\]/);
    assert.equal(text.includes("tokensecret123"), false);
    assert.equal(text.includes("hunter2"), false);
  });
});

describe("shouldSpill", () => {
  it("spills over byte or line thresholds", () => {
    assert.equal(shouldSpill(SPILL_BYTE_THRESHOLD, 1), false);
    assert.equal(shouldSpill(SPILL_BYTE_THRESHOLD + 1, 1), true);
    assert.equal(shouldSpill(1, SPILL_LINE_THRESHOLD + 1), true);
    assert.equal(shouldSpill(1, 1, true), true);
  });
});

describe("store/search/read", () => {
  it("returns inline for small content", () => {
    const receipt = storeOutput({
      content: "hello\nworld",
      sessionId,
      dbPath,
      forceSpill: false,
    });
    assert.equal(receipt.stored, false);
    if (!receipt.stored) {
      assert.equal(receipt.content, "hello\nworld");
    }
  });

  it("stores large content and supports search + read", () => {
    const lines: string[] = [];
    for (let i = 1; i <= 300; i++) {
      lines.push(`line ${i}: ok`);
    }
    lines[149] = "line 150: FATAL boom UNIQUE_NEEDLE_XYZ failed";
    const content = lines.join("\n");
    assert.ok(countLines(content) > SPILL_LINE_THRESHOLD);

    const receipt = storeOutput({
      content,
      sessionId,
      dbPath,
      exitCode: 1,
      command: "fake-test",
      source: "cli",
    });
    assert.equal(receipt.stored, true);
    if (!receipt.stored) throw new Error("expected stored");
    assert.ok(receipt.id);
    assert.equal(receipt.exit_code, 1);
    assert.ok(receipt.summary.signals.some((s) => /FATAL|failed/i.test(s)));

    const found = searchOutputs({
      query: "UNIQUE_NEEDLE_XYZ",
      id: receipt.id,
      sessionId,
      dbPath,
    });
    assert.ok(found.hits.length >= 1);
    assert.equal(found.hits[0].line, 150);

    const window = readOutputLines({
      id: receipt.id,
      startLine: 148,
      endLine: 152,
      sessionId,
      dbPath,
    });
    assert.equal(window.lines.length, 5);
    assert.match(window.lines[2], /UNIQUE_NEEDLE_XYZ/);
  });

  it("rejects oversized read windows", () => {
    const content = Array.from({ length: 250 }, (_, i) => `row ${i}`).join("\n");
    const receipt = storeOutput({ content, sessionId, dbPath, forceSpill: true });
    assert.equal(receipt.stored, true);
    if (!receipt.stored) throw new Error("expected stored");
    assert.throws(
      () =>
        readOutputLines({
          id: receipt.id,
          startLine: 1,
          endLine: 120,
          sessionId,
          dbPath,
        }),
      /hard limit/,
    );
  });
});

describe("buildSummary", () => {
  it("captures head tail and signals", () => {
    const content = ["a", "b", "c", "ERROR: nope", "d", "e"].join("\n");
    const summary = buildSummary(content);
    assert.deepEqual(summary.head.slice(0, 3), ["a", "b", "c"]);
    assert.ok(summary.signals.some((s) => /ERROR/.test(s)));
  });
});
