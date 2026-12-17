import {
  DEFAULT_SESSION_ID,
  SEARCH_DEFAULT_LIMIT,
  SEARCH_MAX_LIMIT,
  SNIPPET_MAX_CHARS,
} from "./constants.js";
import { closeDb, openDb, type Db } from "./db.js";
import { splitLines } from "./sanitize.js";
import type { SearchHit, SearchResult } from "./types.js";

export interface SearchInput {
  query: string;
  id?: string;
  sessionId?: string;
  limit?: number;
  dbPath?: string;
}

function clip(s: string, max = SNIPPET_MAX_CHARS): string {
  if (s.length <= max) return s;
  return `${s.slice(0, max - 1)}…`;
}

/** Build a conservative FTS5 MATCH query from free text. */
export function toFtsQuery(raw: string): string {
  const tokens = raw
    .trim()
    .split(/\s+/)
    .map((t) => t.replace(/["']/g, ""))
    .filter(Boolean);
  if (tokens.length === 0) return '""';
  return tokens.map((t) => `"${t}"`).join(" AND ");
}

function lineHitsInContent(
  id: string,
  content: string,
  query: string,
  limit: number,
  score: number,
): SearchHit[] {
  const needles = query
    .trim()
    .split(/\s+/)
    .map((t) => t.toLowerCase())
    .filter(Boolean);
  if (needles.length === 0) return [];

  const lines = splitLines(content);
  const hits: SearchHit[] = [];
  for (let i = 0; i < lines.length; i++) {
    const lower = lines[i].toLowerCase();
    if (needles.every((n) => lower.includes(n))) {
      hits.push({
        id,
        line: i + 1,
        text: clip(lines[i]),
        score,
      });
      if (hits.length >= limit) break;
    }
  }
  return hits;
}

function candidateDocs(
  db: Db,
  opts: { query: string; id?: string; sessionId: string },
): Array<{ id: string; content: string; rank: number }> {
  const { query, id, sessionId } = opts;

  if (id) {
    const row = db
      .prepare(
        `SELECT id, content FROM outputs WHERE id = ? AND session_id = ?`,
      )
      .get(id, sessionId) as { id: string; content: string } | undefined;
    return row ? [{ id: row.id, content: row.content, rank: 0 }] : [];
  }

  // Prefer FTS to narrow session docs, then fall back to recent docs
  try {
    const ftsQuery = toFtsQuery(query);
    const rows = db
      .prepare(
        `
        SELECT o.id AS id, o.content AS content, bm25(outputs_fts) AS rank
        FROM outputs_fts
        JOIN outputs o ON o.rowid = outputs_fts.rowid
        WHERE outputs_fts MATCH ? AND o.session_id = ?
        ORDER BY rank
        LIMIT 50
      `,
      )
      .all(ftsQuery, sessionId) as Array<{
      id: string;
      content: string;
      rank: number;
    }>;
    if (rows.length > 0) {
      return rows.map((r) => ({
        id: r.id,
        content: r.content,
        rank: Number(r.rank),
      }));
    }
  } catch {
    // FTS query syntax / empty index — fall through
  }

  return (
    db
      .prepare(
        `SELECT id, content FROM outputs WHERE session_id = ? ORDER BY created_at DESC LIMIT 50`,
      )
      .all(sessionId) as Array<{ id: string; content: string }>
  ).map((r) => ({ id: r.id, content: r.content, rank: 0 }));
}

export function searchOutputs(input: SearchInput): SearchResult {
  const query = input.query?.trim();
  if (!query) {
    throw new Error("query is required");
  }
  const sessionId = input.sessionId?.trim() || DEFAULT_SESSION_ID;
  const limit = Math.min(
    Math.max(1, input.limit ?? SEARCH_DEFAULT_LIMIT),
    SEARCH_MAX_LIMIT,
  );

  const db = openDb(sessionId, input.dbPath);
  try {
    const docs = candidateDocs(db, { query, id: input.id, sessionId });
    const hits: SearchHit[] = [];

    for (const doc of docs) {
      const remaining = limit - hits.length;
      if (remaining <= 0) break;
      const scored = lineHitsInContent(
        doc.id,
        doc.content,
        query,
        remaining,
        -doc.rank,
      );
      hits.push(...scored);
    }

    return {
      query,
      hits,
      truncated: hits.length >= limit,
    };
  } finally {
    closeDb(db);
  }
}
