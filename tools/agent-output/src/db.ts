import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { TTL_MS, dbPathForSession } from "./constants.js";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS outputs (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  source TEXT,
  command TEXT,
  cwd TEXT,
  exit_code INTEGER,
  created_at INTEGER NOT NULL,
  byte_len INTEGER NOT NULL,
  line_count INTEGER NOT NULL,
  content TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_outputs_session_created
  ON outputs(session_id, created_at);

CREATE VIRTUAL TABLE IF NOT EXISTS outputs_fts USING fts5(
  content,
  content='outputs',
  content_rowid='rowid',
  tokenize='unicode61'
);

CREATE TRIGGER IF NOT EXISTS outputs_ai AFTER INSERT ON outputs BEGIN
  INSERT INTO outputs_fts(rowid, content) VALUES (new.rowid, new.content);
END;

CREATE TRIGGER IF NOT EXISTS outputs_ad AFTER DELETE ON outputs BEGIN
  INSERT INTO outputs_fts(outputs_fts, rowid, content)
    VALUES ('delete', old.rowid, old.content);
END;

CREATE TRIGGER IF NOT EXISTS outputs_au AFTER UPDATE ON outputs BEGIN
  INSERT INTO outputs_fts(outputs_fts, rowid, content)
    VALUES ('delete', old.rowid, old.content);
  INSERT INTO outputs_fts(rowid, content) VALUES (new.rowid, new.content);
END;
`;

export type Db = DatabaseSync;

export function openDb(sessionId: string, explicitPath?: string): Db {
  const path = explicitPath ?? dbPathForSession(sessionId);
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(SCHEMA);
  purgeExpired(db);
  return db;
}

export function purgeExpired(db: Db, now = Date.now()): number {
  const cutoff = now - TTL_MS;
  const result = db.prepare("DELETE FROM outputs WHERE created_at < ?").run(cutoff);
  return Number(result.changes ?? 0);
}

export function closeDb(db: Db): void {
  db.close();
}
