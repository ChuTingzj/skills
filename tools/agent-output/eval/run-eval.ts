#!/usr/bin/env node
/**
 * Synthetic eval: 50k-line log with one error needle.
 * Measures receipt size and whether search→read locates the line.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { storeOutput } from "../src/store.js";
import { searchOutputs } from "../src/search.js";
import { readOutputLines } from "../src/read.js";

const NEEDLE = "EVAL_UNIQUE_FAILURE_CODE_9f3a";
const ERROR_LINE = 37_421;
const TOTAL_LINES = 50_000;

function estimateTokens(text: string): number {
  // Rough heuristic: ~4 chars per token for mixed logs
  return Math.ceil(text.length / 4);
}

function buildLog(): string {
  const lines: string[] = new Array(TOTAL_LINES);
  for (let i = 0; i < TOTAL_LINES; i++) {
    const n = i + 1;
    if (n === ERROR_LINE) {
      lines[i] = `[error] worker crashed: ${NEEDLE} at offset=${n}`;
    } else {
      lines[i] = `[info] processed batch=${n} status=ok latency_ms=${(n % 97) + 1}`;
    }
  }
  return lines.join("\n");
}

function main(): void {
  const tmp = mkdtempSync(join(tmpdir(), "agent-output-eval-"));
  const dbPath = join(tmp, "outputs.db");
  const sessionId = "eval";

  try {
    const content = buildLog();
    const fullTokens = estimateTokens(content);

    const t0 = Date.now();
    const receipt = storeOutput({
      content,
      sessionId,
      dbPath,
      exitCode: 1,
      command: "eval-fake-job",
      source: "cli",
    });
    const storeMs = Date.now() - t0;

    assert.equal(receipt.stored, true);
    if (!receipt.stored) throw new Error("expected spill");

    const receiptJson = JSON.stringify(receipt);
    const receiptTokens = estimateTokens(receiptJson);

    const t1 = Date.now();
    const search = searchOutputs({
      query: NEEDLE,
      id: receipt.id,
      sessionId,
      dbPath,
    });
    const searchMs = Date.now() - t1;

    assert.ok(search.hits.length >= 1, "search should find needle");
    const hit = search.hits[0];
    assert.equal(hit.line, ERROR_LINE, `expected line ${ERROR_LINE}, got ${hit.line}`);

    const t2 = Date.now();
    const window = readOutputLines({
      id: receipt.id,
      startLine: hit.line - 2,
      endLine: hit.line + 2,
      sessionId,
      dbPath,
    });
    const readMs = Date.now() - t2;

    assert.ok(window.lines.some((l) => l.includes(NEEDLE)));

    const report = {
      ok: true,
      total_lines: TOTAL_LINES,
      error_line: ERROR_LINE,
      store_ms: storeMs,
      search_ms: searchMs,
      read_ms: readMs,
      full_output_est_tokens: fullTokens,
      receipt_est_tokens: receiptTokens,
      token_savings_ratio: Number((1 - receiptTokens / fullTokens).toFixed(4)),
      search_hits: search.hits.length,
      located_line: hit.line,
      secondary_tool_calls: 2,
    };

    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);

    assert.ok(
      receiptTokens < 2000,
      `receipt should be < ~2k tokens, got ~${receiptTokens}`,
    );
    assert.ok(report.token_savings_ratio > 0.95);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

main();
