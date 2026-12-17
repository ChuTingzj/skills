import {
  DEFAULT_SESSION_ID,
  READ_MAX_BYTES,
  READ_MAX_LINES,
} from "./constants.js";
import { closeDb, openDb } from "./db.js";
import { splitLines } from "./sanitize.js";
import type { ReadResult } from "./types.js";

export interface ReadInput {
  id: string;
  startLine: number;
  endLine: number;
  sessionId?: string;
  dbPath?: string;
}

export function readOutputLines(input: ReadInput): ReadResult {
  const id = input.id?.trim();
  if (!id) throw new Error("id is required");

  const start = Math.trunc(input.startLine);
  const end = Math.trunc(input.endLine);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 1 || end < start) {
    throw new Error("start_line and end_line must be 1-based with end_line >= start_line");
  }

  const span = end - start + 1;
  if (span > READ_MAX_LINES) {
    throw new Error(
      `Requested ${span} lines exceeds hard limit of ${READ_MAX_LINES}. Narrow the window.`,
    );
  }

  const sessionId = input.sessionId?.trim() || DEFAULT_SESSION_ID;
  const db = openDb(sessionId, input.dbPath);
  try {
    const row = db
      .prepare(
        `SELECT id, content, line_count FROM outputs WHERE id = ? AND session_id = ?`,
      )
      .get(id, sessionId) as
      | { id: string; content: string; line_count: number }
      | undefined;

    if (!row) {
      throw new Error(`Output not found: ${id} (session ${sessionId})`);
    }

    const all = splitLines(row.content);
    const sliced = all.slice(start - 1, end);
    const payload = sliced.join("\n");
    const byteLen = Buffer.byteLength(payload, "utf8");
    if (byteLen > READ_MAX_BYTES) {
      throw new Error(
        `Requested window is ${byteLen} bytes, exceeds hard limit of ${READ_MAX_BYTES}. Narrow the window.`,
      );
    }

    return {
      id: row.id,
      start_line: start,
      end_line: Math.min(end, all.length),
      line_count: row.line_count,
      lines: sliced,
    };
  } finally {
    closeDb(db);
  }
}
