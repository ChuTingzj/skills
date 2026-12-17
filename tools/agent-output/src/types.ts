import type { DeterministicSummary } from "./summary.js";

export type OutputSource = "shell" | "mcp" | "hook" | "cli" | "unknown";

export interface StoreInput {
  content?: string;
  path?: string;
  sessionId?: string;
  source?: OutputSource;
  command?: string;
  cwd?: string;
  exitCode?: number | null;
  forceSpill?: boolean;
  dbPath?: string;
}

export interface StoredReceipt {
  id: string;
  stored: true;
  session_id: string;
  byte_len: number;
  line_count: number;
  exit_code: number | null;
  command?: string;
  summary: DeterministicSummary;
}

export interface InlineReceipt {
  id: null;
  stored: false;
  session_id: string;
  byte_len: number;
  line_count: number;
  exit_code: number | null;
  command?: string;
  content: string;
}

export type StoreReceipt = StoredReceipt | InlineReceipt;

export interface SearchHit {
  id: string;
  line: number;
  text: string;
  score: number;
}

export interface SearchResult {
  query: string;
  hits: SearchHit[];
  truncated: boolean;
}

export interface ReadResult {
  id: string;
  start_line: number;
  end_line: number;
  line_count: number;
  lines: string[];
}

export interface OutputRow {
  id: string;
  session_id: string;
  source: string | null;
  command: string | null;
  cwd: string | null;
  exit_code: number | null;
  created_at: number;
  byte_len: number;
  line_count: number;
  content: string;
}
