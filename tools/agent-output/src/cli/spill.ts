#!/usr/bin/env node
import { flagBool, flagString, parseArgs, printJson, readStdin } from "./args.js";
import { storeOutput } from "../store.js";

async function main(): Promise<void> {
  const { flags } = parseArgs(process.argv.slice(2));
  if (flags.help || flags.h) {
    process.stderr.write(`Usage: agent-output-spill [options]

Read content from --path, --content, or stdin; spill to SQLite when large.

Options:
  --session <id>       Session id (default: default)
  --path <file>        Read content from file
  --content <text>     Inline content (prefer stdin for large text)
  --command <cmd>      Command label
  --cwd <dir>          Working directory label
  --exit-code <n>      Exit code
  --source <name>      shell | mcp | hook | cli
  --force-spill        Always store even if under threshold
  --db <path>          Explicit SQLite path
  -h, --help
`);
    process.exit(0);
  }

  const path = flagString(flags, "path", "p");
  const contentFlag = flagString(flags, "content");
  let content = contentFlag;
  if (content == null && path == null) {
    if (process.stdin.isTTY) {
      throw new Error("Provide --path, --content, or pipe stdin");
    }
    content = await readStdin();
  }

  const exitRaw = flagString(flags, "exit-code", "exitCode");
  const exitCode = exitRaw != null ? Number(exitRaw) : null;
  if (exitRaw != null && !Number.isFinite(exitCode)) {
    throw new Error(`Invalid --exit-code: ${exitRaw}`);
  }

  const source = flagString(flags, "source") as
    | "shell"
    | "mcp"
    | "hook"
    | "cli"
    | undefined;

  const receipt = storeOutput({
    content: path ? undefined : content,
    path,
    sessionId: flagString(flags, "session", "session-id", "sessionId"),
    command: flagString(flags, "command"),
    cwd: flagString(flags, "cwd"),
    exitCode,
    source: source ?? "cli",
    forceSpill: flagBool(flags, "force-spill", "forceSpill"),
    dbPath: flagString(flags, "db"),
  });

  printJson(receipt);
}

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
