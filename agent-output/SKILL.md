---
name: agent-output
description: >-
  Spill long shell/MCP/tool output into a local SQLite FTS index and keep only a
  short id + deterministic summary in context. Use when a command or tool returns
  a large log, test dump, or JSON blob; when an earlier turn stored an output id;
  or when the user asks to search/read spilled agent output by keyword or line.
---

# Agent Output Spill + FTS

## When to use

- Shell/test/build output is large (roughly >12 KiB or >200 lines), or a prior receipt has `"stored": true`.
- You need to find an error/needle inside a previously spilled blob without reloading the full text.

Do **not** spill tiny structured results (short JSON, single error messages). Do **not** ask for a full dump — there is no full-text API.

## Tools / CLI

Package: [`tools/agent-output`](../../../tools/agent-output).

```bash
cd tools/agent-output && npm install   # once

# Spill (stdin, path, or --content)
npm run spill -- --session <session> --exit-code 1 --command "npm test" < log.txt
# or:  … 2>&1 | npx tsx src/cli/spill.ts --session <session> --command "…"

# Search
npm run search -- --session <session> --id <ID> --query "UNIQUE_NEEDLE"

# Read narrow window (max 100 lines / 32 KiB)
npm run read -- --session <session> --id <ID> --start 148 --end 160
```

MCP (stdio): `npm run mcp` → tools `output_store`, `output_search`, `output_read`.

DB path: `~/.cache/agent-output/<session>/outputs.db` (7-day TTL, session-scoped).

## Workflow after a spill receipt

1. Read `exit_code`, `summary.signals`, then `head` / `tail`.
2. If you need detail: `output_search` / `agent-output-search` with a distinctive keyword (error code, file path, failing test name). Prefer passing `id`.
3. `output_read` / `agent-output-read` a **narrow** window around the hit line (e.g. ±5–20 lines).
4. Never request the entire blob; if a read is rejected for size, shrink the window.

## Receipt shape

```json
{
  "id": "A1B2C3D4",
  "stored": true,
  "byte_len": 184320,
  "line_count": 4120,
  "exit_code": 1,
  "summary": {
    "head": ["…"],
    "tail": ["…"],
    "signals": ["ERROR: …"],
    "hint": "Use output_search(id, query) or output_read(id, start_line, end_line)"
  }
}
```

`"stored": false` means the body is inline in `content` — no follow-up tools needed.
