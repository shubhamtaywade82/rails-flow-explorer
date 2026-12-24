#!/usr/bin/env node
// RFE-CAP-S0 upstream probe. Runs one plan of MCP calls against one worktree.
// Raw responses go to a local output directory that git ignores. The probe does not commit anything.
// Usage: node spikes/s0/scripts/upstream-probe.mjs --worktree <abs> --plan <plan.json> --out <dir>
import { spawn, execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { createWriteStream, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SPIKE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const flag = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};

function preflight(worktree, freeze) {
  const git = (args) => execFileSync('git', args, { cwd: worktree, encoding: 'utf8' }).trim();
  const head = git(['rev-parse', 'HEAD']);
  const origin = git(['config', '--get', 'remote.origin.url']);
  const dirty = git(['status', '--porcelain', '--untracked-files=no']);
  const gem = execFileSync('rails-ai-context', ['version'], { encoding: 'utf8' }).trim();
  const checks = {
    head_matches_fixture_freeze: head === freeze.application.fixture_commit_sha,
    origin_is_expense_pro: /shubhamtaywade82\/expense_pro(\.git)?$/i.test(origin),
    tracked_clean: dirty === '',
    gem_version_pinned: gem.includes('v5.39.1'),
  };
  return { worktree, head, origin, gem_version_output: gem, checks, passed: Object.values(checks).every(Boolean) };
}

function startServer(worktree, logPath) {
  const child = spawn('rails-ai-context', ['serve', `--app-path=${worktree}`], { cwd: worktree, stdio: ['pipe', 'pipe', 'pipe'] });
  child.stderr.pipe(createWriteStream(logPath));
  const pending = new Map();
  let nextId = 1;
  let nonJsonLines = 0;
  createInterface({ input: child.stdout }).on('line', (line) => {
    let msg;
    try { msg = JSON.parse(line); } catch { nonJsonLines += 1; return; }
    if (msg.id !== undefined && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  });
  const request = (method, params, timeoutMs) => new Promise((done, fail) => {
    const id = nextId++;
    const timer = setTimeout(() => { pending.delete(id); fail(new Error(`timeout ${method} after ${timeoutMs}ms`)); }, timeoutMs);
    pending.set(id, (msg) => { clearTimeout(timer); done(msg); });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
  const notify = (method, params) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
  return { child, request, notify, nonJsonLines: () => nonJsonLines };
}

async function runPlan(server, plan, outDir) {
  const summary = [];
  for (const [index, step] of plan.entries()) {
    const seq = String(index + 1).padStart(3, '0');
    const startedAt = new Date().toISOString();
    const t0 = performance.now();
    const isList = step.method === 'tools/list';
    const params = isList ? {} : { name: step.tool, arguments: step.arguments };
    let response = null;
    let error = null;
    try {
      response = await server.request(step.method ?? 'tools/call', params, step.timeoutMs ?? 120000);
    } catch (err) {
      error = err.message;
    }
    const durationMs = Math.round(performance.now() - t0);
    const record = { seq, name: step.name, method: step.method ?? 'tools/call', tool: step.tool ?? null, arguments: step.arguments ?? null, startedAt, durationMs, error, response };
    writeFileSync(join(outDir, `${seq}-${step.name}.json`), `${JSON.stringify(record, null, 2)}\n`);
    summary.push({ seq, name: step.name, durationMs, error, is_error: response?.result?.isError ?? null });
  }
  return summary;
}

async function main() {
  const worktree = resolve(flag('worktree') ?? '');
  const outDir = resolve(flag('out') ?? '');
  const plan = JSON.parse(readFileSync(resolve(flag('plan')), 'utf8'));
  const freeze = JSON.parse(readFileSync(join(SPIKE, 'captures', '000-freeze.json'), 'utf8'));
  mkdirSync(outDir, { recursive: true });
  const pre = preflight(worktree, freeze);
  writeFileSync(join(outDir, 'preflight.json'), `${JSON.stringify(pre, null, 2)}\n`);
  if (!pre.passed) { console.error(`PREFLIGHT FAILED: ${JSON.stringify(pre.checks)}`); process.exit(2); }
  const server = startServer(worktree, join(outDir, 'server-stderr.log'));
  try {
    const init = await server.request('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'rfe-s0-probe', version: '0.1.0' } }, 180000);
    server.notify('notifications/initialized', {});
    writeFileSync(join(outDir, '000-initialize.json'), `${JSON.stringify(init, null, 2)}\n`);
    const summary = await runPlan(server, plan, outDir);
    writeFileSync(join(outDir, 'summary.json'), `${JSON.stringify({ steps: summary, non_json_stdout_lines: server.nonJsonLines() }, null, 2)}\n`);
    console.log(JSON.stringify({ preflight_passed: true, steps: summary.map(({ seq, name, durationMs, error, is_error }) => ({ seq, name, durationMs, error, is_error })) }, null, 2));
  } finally {
    server.child.kill('SIGTERM');
  }
}

main().catch((err) => { console.error(`PROBE ERROR: ${err.message}`); process.exit(1); });
