#!/usr/bin/env node
import { flagString, parseArgs, printJson } from "./args.js";
import { readOutputLines } from "../read.js";

function main(): void {
  const { flags, positional } = parseArgs(process.argv.slice(2));
  if (flags.help || flags.h) {
    process.stderr.write(`Usage: agent-output-read --id <id> --start <n> --end <n> [options]

Options:
  --id <id>            Output id (required)
  --start <n>          Start line, 1-based (required)
  --end <n>            End line, inclusive (required)
  --session <id>       Session id (default: default)
  --db <path>          Explicit SQLite path
  -h, --help

Hard limits: max 100 lines or 32 KiB per call.
`);
    process.exit(0);
  }

  const id = flagString(flags, "id") ?? positional[0];
  const startRaw = flagString(flags, "start", "start-line", "startLine");
  const endRaw = flagString(flags, "end", "end-line", "endLine");
  if (!id) throw new Error("--id is required");
  if (startRaw == null || endRaw == null) {
    throw new Error("--start and --end are required");
  }
  const startLine = Number(startRaw);
  const endLine = Number(endRaw);
  if (!Number.isFinite(startLine) || !Number.isFinite(endLine)) {
    throw new Error("Invalid --start / --end");
  }

  const result = readOutputLines({
    id,
    startLine,
    endLine,
    sessionId: flagString(flags, "session", "session-id", "sessionId"),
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
