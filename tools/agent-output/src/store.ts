import { readFileSync } from "node:fs";
import {
  DEFAULT_SESSION_ID,
  SPILL_BYTE_THRESHOLD,
  SPILL_LINE_THRESHOLD,
} from "./constants.js";
import { closeDb, openDb } from "./db.js";
import { newOutputId } from "./ids.js";
import { countLines, sanitize } from "./sanitize.js";
import { buildSummary } from "./summary.js";
import type { StoreInput, StoreReceipt } from "./types.js";

function resolveContent(input: StoreInput): string {
  if (input.content != null && input.path != null) {
    throw new Error("Provide either content or path, not both");
  }
  if (input.path != null) {
    return readFileSync(input.path, "utf8");
  }
  if (input.content != null) {
    return input.content;
  }
  throw new Error("Provide content or path");
}

export function shouldSpill(
  byteLen: number,
  lineCount: number,
  forceSpill = false,
): boolean {
  if (forceSpill) return true;
  return byteLen > SPILL_BYTE_THRESHOLD || lineCount > SPILL_LINE_THRESHOLD;
}

export function storeOutput(input: StoreInput): StoreReceipt {
  const sessionId = input.sessionId?.trim() || DEFAULT_SESSION_ID;
  const raw = resolveContent(input);
  const { text, truncated } = sanitize(raw);
  const byteLen = Buffer.byteLength(text, "utf8");
  const lineCount = countLines(text);
  const exitCode = input.exitCode ?? null;

  if (!shouldSpill(byteLen, lineCount, input.forceSpill)) {
    const receipt: StoreReceipt = {
      id: null,
      stored: false,
      session_id: sessionId,
      byte_len: byteLen,
      line_count: lineCount,
      exit_code: exitCode,
      content: text,
    };
    if (input.command) receipt.command = input.command;
    return receipt;
  }

  const id = newOutputId();
  const db = openDb(sessionId, input.dbPath);
  try {
    const insert = db.prepare(`
      INSERT INTO outputs (
        id, session_id, source, command, cwd, exit_code,
        created_at, byte_len, line_count, content
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    db.exec("BEGIN");
    try {
      insert.run(
        id,
        sessionId,
        input.source ?? "unknown",
        input.command ?? null,
        input.cwd ?? null,
        exitCode,
        Date.now(),
        byteLen,
        lineCount,
        text,
      );
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }

    const summary = buildSummary(text, { truncated });
    const receipt: StoreReceipt = {
      id,
      stored: true,
      session_id: sessionId,
      byte_len: byteLen,
      line_count: lineCount,
      exit_code: exitCode,
      summary,
    };
    if (input.command) receipt.command = input.command;
    return receipt;
  } finally {
    closeDb(db);
  }
}
