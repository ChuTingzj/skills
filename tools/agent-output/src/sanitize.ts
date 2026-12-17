import { MAX_CONTENT_BYTES } from "./constants.js";

const ANSI_RE = /\u001b\[[0-9;]*[a-zA-Z]|\u001b\][^\u0007]*(?:\u0007|\u001b\\)/g;
const CR_PROGRESS_RE = /\r(?!\n)/g;

const REDACT_PATTERNS: RegExp[] = [
  /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi,
  /\bsk-[A-Za-z0-9]{10,}/g,
  /\b(password|passwd|pwd|secret|token|api[_-]?key)\s*[=:]\s*\S+/gi,
  /\b(x-api-key|authorization)\s*[=:]\s*\S+/gi,
];

export interface SanitizeResult {
  text: string;
  truncated: boolean;
  originalByteLen: number;
}

/** Strip ANSI, carriage-return progress noise, redact secrets, enforce size cap. */
export function sanitize(raw: string): SanitizeResult {
  const originalByteLen = Buffer.byteLength(raw, "utf8");
  let text = raw.replace(ANSI_RE, "").replace(CR_PROGRESS_RE, "\n");

  for (const re of REDACT_PATTERNS) {
    text = text.replace(re, (match) => {
      const sep = match.search(/[=:\s]/);
      if (sep >= 0 && /^(password|passwd|pwd|secret|token|api[_-]?key|x-api-key|authorization)/i.test(match)) {
        return `${match.slice(0, sep + 1)}[REDACTED]`;
      }
      return "[REDACTED]";
    });
  }

  let truncated = false;
  if (Buffer.byteLength(text, "utf8") > MAX_CONTENT_BYTES) {
    // Truncate on UTF-8 byte boundary
    const buf = Buffer.from(text, "utf8").subarray(0, MAX_CONTENT_BYTES);
    text = buf.toString("utf8").replace(/\uFFFD$/, "");
    truncated = true;
  }

  return { text, truncated, originalByteLen };
}

export function splitLines(text: string): string[] {
  if (text.length === 0) return [];
  const lines = text.split("\n");
  // Preserve trailing empty line semantics: "a\n" → ["a", ""]
  return lines;
}

export function countLines(text: string): number {
  if (text.length === 0) return 0;
  let count = 1;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) count++;
  }
  // Text ending with \n: last empty segment still counts as a line for split,
  // but for "line_count" of log content we treat trailing newline as not adding
  // an extra blank line beyond splitLines length.
  return splitLines(text).length;
}
