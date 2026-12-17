#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { storeOutput } from "../store.js";
import { searchOutputs } from "../search.js";
import { readOutputLines } from "../read.js";

function textResult(payload: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }],
  };
}

function errorResult(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  return {
    isError: true,
    content: [{ type: "text" as const, text: message }],
  };
}

const server = new McpServer({
  name: "agent-output",
  version: "0.1.0",
});

server.tool(
  "output_store",
  "Store long tool/shell output in SQLite FTS. Returns a short receipt (id + summary) when spilled, or full content when under threshold.",
  {
    content: z.string().optional().describe("Raw output text"),
    path: z.string().optional().describe("Path to a file to ingest instead of content"),
    session_id: z.string().optional().describe("Session scope (default: default)"),
    command: z.string().optional().describe("Command or tool label"),
    cwd: z.string().optional(),
    exit_code: z.number().int().optional(),
    source: z.enum(["shell", "mcp", "hook", "cli", "unknown"]).optional(),
    force_spill: z.boolean().optional().describe("Always store even if small"),
    db_path: z.string().optional().describe("Explicit SQLite path"),
  },
  async (args) => {
    try {
      const receipt = storeOutput({
        content: args.content,
        path: args.path,
        sessionId: args.session_id,
        command: args.command,
        cwd: args.cwd,
        exitCode: args.exit_code ?? null,
        source: args.source,
        forceSpill: args.force_spill,
        dbPath: args.db_path,
      });
      return textResult(receipt);
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  "output_search",
  "Full-text search over spilled outputs. Prefer searching by id when known. Returns line-numbered snippets (max 50).",
  {
    query: z.string().describe("Keywords to search"),
    id: z.string().optional().describe("Limit to one output id"),
    session_id: z.string().optional(),
    limit: z.number().int().min(1).max(50).optional(),
    db_path: z.string().optional(),
  },
  async (args) => {
    try {
      const result = searchOutputs({
        query: args.query,
        id: args.id,
        sessionId: args.session_id,
        limit: args.limit,
        dbPath: args.db_path,
      });
      return textResult(result);
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  "output_read",
  "Read a line window from a spilled output (1-based inclusive). Hard limit: 100 lines or 32 KiB per call. No full-text dump API.",
  {
    id: z.string().describe("Output id from a store receipt"),
    start_line: z.number().int().min(1),
    end_line: z.number().int().min(1),
    session_id: z.string().optional(),
    db_path: z.string().optional(),
  },
  async (args) => {
    try {
      const result = readOutputLines({
        id: args.id,
        startLine: args.start_line,
        endLine: args.end_line,
        sessionId: args.session_id,
        dbPath: args.db_path,
      });
      return textResult(result);
    } catch (err) {
      return errorResult(err);
    }
  },
);

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("[agent-output] MCP server ready");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
