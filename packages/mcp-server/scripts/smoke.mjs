// Smoke test for the shipped artifact: starts dist/rfe-mcp.mjs as a child process, performs the MCP handshake over
// stdio, and checks the advertised tools. Runs in a temporary Rails-shaped directory with an isolated cache, so it
// reads nothing from the developer's machine and calls no upstream service.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// RFE_MCP_BUNDLE lets the same check run against an installed copy, which is what users actually run.
const BUNDLE = process.env.RFE_MCP_BUNDLE ?? join(PACKAGE_ROOT, "dist", "rfe-mcp.mjs");
const REQUIRED_TOOLS = ["rfe_health", "rfe_get_capabilities"];
const TIMEOUT_MS = 20_000;

function railsShapedDirectory() {
  const root = mkdtempSync(join(tmpdir(), "rfe-mcp-smoke-"));
  mkdirSync(join(root, "config"), { recursive: true });
  writeFileSync(join(root, "config", "routes.rb"), "Rails.application.routes.draw {}\n");
  return root;
}

function startServer(cwd) {
  const env = { ...process.env, XDG_CACHE_HOME: join(cwd, ".cache") };
  return spawn(process.execPath, [BUNDLE], { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
}

// Reads newline-delimited JSON-RPC until the response with `id` arrives.
function request(child, id, method, params) {
  return new Promise((resolveRequest, reject) => {
    let buffer = "";
    const timer = setTimeout(() => reject(new Error(`${method} timed out`)), TIMEOUT_MS);
    const onData = (chunk) => {
      buffer += chunk;
      for (let end = buffer.indexOf("\n"); end >= 0; end = buffer.indexOf("\n")) {
        const line = buffer.slice(0, end).trim();
        buffer = buffer.slice(end + 1);
        if (!line) continue;
        const message = JSON.parse(line);
        if (message.id === id) {
          clearTimeout(timer);
          child.stdout.off("data", onData);
          resolveRequest(message);
        }
      }
    };
    child.stdout.on("data", onData);
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
  });
}

async function main() {
  const cwd = railsShapedDirectory();
  const child = startServer(cwd);
  try {
    const init = await request(child, 1, "initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "rfe-mcp-smoke", version: "0.0.0" },
    });
    if (!init.result) throw new Error(`initialize failed: ${JSON.stringify(init.error ?? init)}`);
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
    const list = await request(child, 2, "tools/list", {});
    const names = (list.result?.tools ?? []).map((tool) => tool.name);
    const missing = REQUIRED_TOOLS.filter((name) => !names.includes(name));
    if (missing.length > 0) throw new Error(`tools/list lacks: ${missing.join(", ")}`);
    console.log(`smoke ok: ${names.length} tools, including ${REQUIRED_TOOLS.join(", ")}`);
  } finally {
    child.kill();
    rmSync(cwd, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(`smoke failed: ${err.message}`);
  process.exitCode = 1;
});
