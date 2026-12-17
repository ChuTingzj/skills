import { homedir } from "node:os";
import { join } from "node:path";

/** Spill when content exceeds this many bytes. */
export const SPILL_BYTE_THRESHOLD = 12_288;

/** Spill when content exceeds this many lines. */
export const SPILL_LINE_THRESHOLD = 200;

/** Hard cap on stored content size (bytes). Larger bodies are truncated. */
export const MAX_CONTENT_BYTES = 20 * 1024 * 1024;

/** Max lines returned by a single output_read. */
export const READ_MAX_LINES = 100;

/** Max bytes returned by a single output_read. */
export const READ_MAX_BYTES = 32 * 1024;

/** Default / max hits for output_search. */
export const SEARCH_DEFAULT_LIMIT = 20;
export const SEARCH_MAX_LIMIT = 50;

/** Snippet length for search hits and signal lines. */
export const SNIPPET_MAX_CHARS = 200;

/** Head / tail lines included in deterministic summary. */
export const SUMMARY_HEAD_LINES = 8;
export const SUMMARY_TAIL_LINES = 8;
export const SUMMARY_MAX_SIGNALS = 12;

/** TTL for stored outputs (ms). */
export const TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Crockford base32 alphabet (no I, L, O, U). */
export const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export const DEFAULT_SESSION_ID = "default";

export function cacheRoot(): string {
  return join(homedir(), ".cache", "agent-output");
}

export function dbPathForSession(sessionId: string): string {
  return join(cacheRoot(), sessionId, "outputs.db");
}

export const SIGNAL_RE =
  /error|exception|fatal|traceback|fail(?:ed|ure)?|panic|eaddrinuse|enoent|eacces|denied|timeout|timed out|uncaught|unhandled/i;
