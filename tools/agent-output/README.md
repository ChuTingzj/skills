# agent-output

Spill long agent tool/shell output into SQLite FTS5. Return a short **id + deterministic summary**; recover details via keyword search or line-window reads.

## Quick start

```bash
cd tools/agent-output
npm install

# Spill from stdin
seq 1 300 | npm run spill -- --session demo --command "seq" --force-spill

# Search / read (use id from receipt)
npm run search -- --session demo --query "150"
npm run read -- --session demo --id <ID> --start 1 --end 20

# Eval (50k-line needle hunt)
npm run eval
```

## MCP

```bash
npm run mcp
```

Register in Cursor MCP settings as a stdio server:

```json
{
  "command": "npx",
  "args": ["tsx", "src/mcp/server.ts"],
  "cwd": "/absolute/path/to/tools/agent-output"
}
```

Tools: `output_store`, `output_search`, `output_read`.

## Design caps

| Gate | Value |
|------|-------|
| Spill threshold | >12 KiB or >200 lines |
| Max stored body | 20 MiB (then truncated) |
| `output_read` | ≤100 lines and ≤32 KiB |
| `output_search` | ≤50 hits |
| TTL | 7 days per session DB |

Uses Node built-in `node:sqlite` (Node ≥22). See [`.cursor/skills/agent-output/SKILL.md`](../../.cursor/skills/agent-output/SKILL.md).
