#!/usr/bin/env node
import { flagString, parseArgs, printJson } from "./args.js";
import { searchOutputs } from "../search.js";

function main(): void {
  const { flags, positional } = parseArgs(process.argv.slice(2));
  if (flags.help || flags.h) {
    process.stderr.write(`Usage: agent-output-search --query <q> [options]

Options:
  --query <q>          Search query (required)
  --id <id>            Limit to one output id
  --session <id>       Session id (default: default)
  --limit <n>          Max hits (default 20, max 50)
  --db <path>          Explicit SQLite path
  -h, --help
`);
    process.exit(0);
  }

  const query = flagString(flags, "query", "q") ?? positional[0];
  if (!query) throw new Error("--query is required");

  const limitRaw = flagString(flags, "limit");
  const limit = limitRaw != null ? Number(limitRaw) : undefined;
  if (limitRaw != null && !Number.isFinite(limit)) {
    throw new Error(`Invalid --limit: ${limitRaw}`);
  }

  const result = searchOutputs({
    query,
    id: flagString(flags, "id"),
    sessionId: flagString(flags, "session", "session-id", "sessionId"),
    limit,
    dbPath: flagString(flags, "db"),
  });
  printJson(result);
}

try {
  main();
} catch (err) {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
}
