import {
  SIGNAL_RE,
  SNIPPET_MAX_CHARS,
  SUMMARY_HEAD_LINES,
  SUMMARY_MAX_SIGNALS,
  SUMMARY_TAIL_LINES,
} from "./constants.js";
import { splitLines } from "./sanitize.js";

export interface DeterministicSummary {
  head: string[];
  tail: string[];
  signals: string[];
  hint: string;
  truncated?: boolean;
}

function clip(s: string, max = SNIPPET_MAX_CHARS): string {
  if (s.length <= max) return s;
  return `${s.slice(0, max - 1)}…`;
}

export function buildSummary(
  content: string,
  opts: { truncated?: boolean } = {},
): DeterministicSummary {
  const lines = splitLines(content);
  const head = lines.slice(0, SUMMARY_HEAD_LINES).map((l) => clip(l));
  const tail =
    lines.length <= SUMMARY_HEAD_LINES
      ? []
      : lines.slice(-SUMMARY_TAIL_LINES).map((l) => clip(l));

  const signals: string[] = [];
  for (const line of lines) {
    if (SIGNAL_RE.test(line)) {
      signals.push(clip(line));
      if (signals.length >= SUMMARY_MAX_SIGNALS) break;
    }
  }

  const summary: DeterministicSummary = {
    head,
    tail,
    signals,
    hint: "Use output_search(id, query) or output_read(id, start_line, end_line)",
  };
  if (opts.truncated) summary.truncated = true;
  return summary;
}
