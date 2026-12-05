#!/usr/bin/env node
// E-SCOPE v2.2 runner. One server process. Preflight first; a failed preflight makes zero search calls.
// Then the planned calls in order, no retries. Any static response, static stderr line or transport error stops the
// remaining calls at once (protocol v2.2 section 4). Raw records stay in the git-ignored raw directory.
// Usage: node run-scope-v22.mjs --plan probe-plan.json --raw <dir>
import { spawn, execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { createWriteStream, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { runtimeStopAfterCall, preflightVerdict, tierOfRuntimeInfo } from './runner-logic-v22.mjs';
import { pathToFileURL } from 'node:url';

// Declared runtime (freeze-v2.2.json). The preflight and the server use this one environment.
export const RUNTIME = {
  fixture: '/home/user/expense_pro-s0-fixture',
  revision: '7529de07d3b89858c2378e1b77df860dcab4760c',
  ruby_bin: '/opt/rbenv/versions/3.4.9/bin',
  ruby_version: '3.4.9',
  bundler_version: '2.6.9',
  bundle_path: '/opt/bundles/expense_pro-7529de0',
  gem: 'rails-ai-context',
  gem_version: '5.39.1',
  gem_sha256: 'b758b670cb1736fab85b3b2c7b703a3c88aed8410c6293ec566953271dccf7f7',
  boot_timeout_seconds: '120',
  boot_wait_ms: 150000,
  call_timeout_ms: 120000,
};

export function serverEnv() {
  return {
    ...process.env,
    PATH: `${RUNTIME.ruby_bin}:${process.env.PATH}`,
    BUNDLE_PATH: RUNTIME.bundle_path,
    BUNDLE_FROZEN: 'true',
    RAILS_AI_CONTEXT_BOOT_TIMEOUT: RUNTIME.boot_timeout_seconds,
  };
}

const run = (cmd, args, cwd = RUNTIME.fixture) => {
  try {
    return { ok: true, out: execFileSync(cmd, args, { cwd, env: serverEnv(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() };
  } catch (err) {
    return { ok: false, out: `${err.stdout ?? ''}${err.stderr ?? ''}`.trim() };
  }
};

// Local checks: git, toolchain, bundle, gem identity. No server, no upstream call.
export function localChecks() {
  const head = run('git', ['rev-parse', 'HEAD']).out;
  const tracked = run('git', ['status', '--porcelain', '--untracked-files=no']).out;
  const banner = run('git', ['grep', '-l', '-F', '-e', '[STATIC]', '-e', 'App boot failed', '--', '*.rb']);
  const fetchDir = join(RUNTIME.bundle_path, '..', 'gemfetch-check');
  mkdirSync(fetchDir, { recursive: true });
  const fetched = run('gem', ['fetch', RUNTIME.gem, '-v', RUNTIME.gem_version], fetchDir);
  const sha = fetched.ok ? run('sha256sum', [join(fetchDir, `${RUNTIME.gem}-${RUNTIME.gem_version}.gem`)]).out.split(' ')[0] : '';
  return {
    fixture_head_is_revision: head === RUNTIME.revision,
    fixture_tracked_clean: tracked === '',
    no_banner_text_in_tracked_rb: !banner.ok || banner.out === '',
    ruby_3_4_9: run('ruby', ['-v']).out.startsWith(`ruby ${RUNTIME.ruby_version}`),
    bundler_2_6_9: run('bundle', ['-v']).out.includes(RUNTIME.bundler_version),
    bundle_check: run('bundle', ['check']).ok,
    gem_5_39_1: run(RUNTIME.gem, ['version']).out.includes(`v${RUNTIME.gem_version}`),
    gem_sha256_matches: sha === RUNTIME.gem_sha256,
  };
}

export function textOf(response) {
  return (response?.result?.content ?? []).map((c) => c.text ?? '').join('\n');
}

function startServer(stderrPath) {
  const child = spawn(RUNTIME.gem, ['serve', `--app-path=${RUNTIME.fixture}`], { cwd: RUNTIME.fixture, env: serverEnv(), stdio: ['pipe', 'pipe', 'pipe'] });
  const sink = createWriteStream(stderrPath);
  const stderr = [];
  createInterface({ input: child.stderr }).on('line', (line) => { stderr.push(line); sink.write(`${line}\n`); });
  const pending = new Map();
  let nextId = 1;
  createInterface({ input: child.stdout }).on('line', (line) => {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (msg.id !== undefined && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  });
  const request = (method, params, timeoutMs) => new Promise((done, fail) => {
    const id = nextId++;
    const timer = setTimeout(() => { pending.delete(id); fail(new Error(`timeout ${method} after ${timeoutMs}ms`)); }, timeoutMs);
    pending.set(id, (msg) => { clearTimeout(timer); done(msg); });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
  const notify = (method, params) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
  return { child, stderr, sink, request, notify };
}

// Waits for the server's own "started" line. Returns the boot time and every static-tier line seen before it.
async function waitForBoot(server, startedAt) {
  const deadline = Date.now() + RUNTIME.boot_wait_ms;
  while (Date.now() < deadline) {
    if (server.stderr.some((l) => l.includes('MCP server started'))) {
      return { started: true, boot_ms: Date.now() - startedAt, static_lines: server.stderr.filter((l) => /App boot failed|static tier active|Serving static analysis/.test(l)) };
    }
    await new Promise((r) => { setTimeout(r, 200); });
  }
  return { started: false, boot_ms: Date.now() - startedAt, static_lines: [] };
}

const pad = (n) => String(n).padStart(3, '0');

async function main() {
  const planPath = resolve(process.argv[process.argv.indexOf('--plan') + 1]);
  const rawDir = resolve(process.argv[process.argv.indexOf('--raw') + 1]);
  const plan = JSON.parse(readFileSync(planPath, 'utf8'));
  mkdirSync(rawDir, { recursive: true });
  const status = { calls_planned: plan.length, calls_made: 0, stop: null, stop_arm: null, stop_detail: null, preflight: null };

  const local = localChecks();
  const localVerdict = preflightVerdict(local);
  if (!localVerdict.passed) {
    status.preflight = { passed: false, failed: localVerdict.failed, stage: 'local' };
    status.stop = 'preflight_failed';
    writeFileSync(join(rawDir, 'run-status-v22.json'), `${JSON.stringify(status, null, 2)}\n`);
    console.log(JSON.stringify(status, null, 2));
    process.exit(2);
  }

  const startedAt = Date.now();
  const server = startServer(join(rawDir, 'server-stderr.log'));
  try {
    const boot = await waitForBoot(server, startedAt);
    const bootVerdict = preflightVerdict({ server_started: boot.started, no_static_boot_lines: boot.static_lines.length === 0 });
    if (!bootVerdict.passed) {
      status.preflight = { passed: false, failed: bootVerdict.failed, stage: 'boot', boot_ms: boot.boot_ms, static_lines: boot.static_lines };
      status.stop = 'preflight_failed';
      writeFileSync(join(rawDir, 'run-status-v22.json'), `${JSON.stringify(status, null, 2)}\n`);
      console.log(JSON.stringify(status, null, 2));
      process.exitCode = 2;
      return;
    }
    await server.request('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'rfe-s0-scope-v22', version: '2.2' } }, 180000);
    server.notify('notifications/initialized', {});
    const tier = await server.request('tools/call', { name: 'rails_runtime_info', arguments: { detail: 'summary', section: 'connections' } }, RUNTIME.call_timeout_ms);
    const servedVerdict = preflightVerdict({ served_tier_reported: tierOfRuntimeInfo(Boolean(tier.result), textOf(tier)) === 'served' });
    writeFileSync(join(rawDir, 'preflight-runtime-info.json'), `${JSON.stringify({ name: 'preflight-runtime-info', tool: 'rails_runtime_info', response: tier }, null, 2)}\n`);
    status.preflight = { passed: localVerdict.passed && bootVerdict.passed && servedVerdict.passed, stage: 'complete', local, boot_ms: boot.boot_ms, served_failed: servedVerdict.failed };
    if (!servedVerdict.passed) {
      status.stop = 'preflight_failed';
      writeFileSync(join(rawDir, 'run-status-v22.json'), `${JSON.stringify(status, null, 2)}\n`);
      console.log(JSON.stringify(status, null, 2));
      process.exitCode = 2;
      return;
    }
    if (process.argv.includes('--preflight-only')) {
      status.stop = 'preflight_only';
      return;
    }
    await runPlan(server, plan, rawDir, status);
  } finally {
    writeFileSync(join(rawDir, 'run-status-v22.json'), `${JSON.stringify(status, null, 2)}\n`);
    server.child.kill('SIGTERM');
    server.sink.end();
  }
  console.log(JSON.stringify(status, null, 2));
}

async function runPlan(server, plan, rawDir, status) {
  let mark = server.stderr.length;
  for (const [index, step] of plan.entries()) {
    const seq = pad(index + 1);
    const startedAt = new Date().toISOString();
    let response = null;
    let error = null;
    try {
      response = await server.request('tools/call', { name: step.tool, arguments: step.arguments }, RUNTIME.call_timeout_ms);
    } catch (err) {
      error = err.message;
    }
    status.calls_made += 1;
    const record = { seq, name: step.name, method: 'tools/call', tool: step.tool, arguments: step.arguments, startedAt, error, response };
    writeFileSync(join(rawDir, `${seq}-${step.name}.json`), `${JSON.stringify(record, null, 2)}\n`);
    const since = server.stderr.slice(mark);
    mark = server.stderr.length;
    const stop = error || response?.error || !response?.result ? 'transport_error' : runtimeStopAfterCall({ text: textOf(response), stderrSinceLastCall: since });
    if (stop) {
      status.stop = stop === 'transport_error' ? 'transport_error' : 'runtime_mode_failure';
      status.stop_arm = step.name;
      status.stop_detail = stop;
      return;
    }
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) main().catch((err) => { console.error(`RUNNER ERROR: ${err.message}`); process.exit(1); });
