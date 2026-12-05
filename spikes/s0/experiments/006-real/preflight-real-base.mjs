#!/usr/bin/env node
// E-REAL base preflight. Targets the separate base checkout only. Not the E-SCOPE fixture runner.
// Authorised scope (review, section 3): start rails-ai-context serve on the base checkout; MCP initialize; exactly one
// rails_runtime_info tier probe; record boot status, served/static classification, runtime identity and relevant
// configuration; stop the server; keep the raw preflight evidence outside tracked files.
// NOT authorised and never called: rails_search_code, any E-REAL search call, migrations, seeds, data mutations, external APIs.
// Fails closed: anything other than a confirmed served tier is a preflight failure.
import { spawn, execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { createWriteStream, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tierOfProbe, textOfResponse } from '../005-scope-v2/runner-logic-v221.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

export const BASE = {
  checkout: '/home/user/checkouts/expense_pro-6b5d0f7',
  sha: '6b5d0f762170e61644106ac940ed68b496eb6e68',
  ruby_bin: '/opt/rbenv/versions/3.4.9/bin',
  ruby_version: '3.4.9',
  bundler_version: '2.6.9',
  bundle_path: '/opt/bundles/expense_pro-7529de0',   // verified for this lock: the base and the fixture share Gemfile and Gemfile.lock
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
    PATH: `${BASE.ruby_bin}:${process.env.PATH}`,
    BUNDLE_PATH: BASE.bundle_path,
    BUNDLE_FROZEN: 'true',
    RAILS_AI_CONTEXT_BOOT_TIMEOUT: BASE.boot_timeout_seconds,
  };
}

const run = (cmd, args, cwd = BASE.checkout) => {
  try {
    return { ok: true, out: execFileSync(cmd, args, { cwd, env: serverEnv(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() };
  } catch (err) {
    return { ok: false, out: `${err.stdout ?? ''}${err.stderr ?? ''}`.trim() };
  }
};

// Local checks: identity, cleanliness (tracked, untracked and ignored), lock identity, toolchain, bundle, gem.
export function localChecks() {
  const head = run('git', ['rev-parse', 'HEAD']).out;
  const status = run('git', ['status', '--porcelain', '--ignored']).out;
  const baseGemfile = run('git', ['show', `${BASE.sha}:Gemfile`]).out;
  const baseLock = run('git', ['show', `${BASE.sha}:Gemfile.lock`]).out;
  const curGemfile = run('git', ['show', 'HEAD:Gemfile']).out;
  const curLock = run('git', ['show', 'HEAD:Gemfile.lock']).out;
  const banner = run('git', ['grep', '-l', '-F', '-e', '[STATIC]', '-e', 'App boot failed', '--', '*.rb']);
  const fetchDir = join(BASE.bundle_path, '..', 'gemfetch-check');
  mkdirSync(fetchDir, { recursive: true });
  const fetched = run('gem', ['fetch', BASE.gem, '-v', BASE.gem_version], fetchDir);
  const sha = fetched.ok ? run('sha256sum', [join(fetchDir, `${BASE.gem}-${BASE.gem_version}.gem`)]).out.split(' ')[0] : '';
  return {
    base_head_is_sha: head === BASE.sha,
    checkout_clean_including_ignored_and_untracked: status === '',
    gemfile_and_lock_match_base: baseGemfile !== '' && baseGemfile === curGemfile && baseLock !== '' && baseLock === curLock,
    no_banner_text_in_tracked_rb: !banner.ok || banner.out === '',
    ruby_3_4_9: run('ruby', ['-v']).out.startsWith(`ruby ${BASE.ruby_version}`),
    bundler_2_6_9: run('bundle', ['-v']).out.includes(BASE.bundler_version),
    bundle_check: run('bundle', ['check']).ok,
    gem_5_39_1: run(BASE.gem, ['version']).out.includes(`v${BASE.gem_version}`),
    gem_sha256_matches: sha === BASE.gem_sha256,
    rg_14_1_0: run('rg', ['--version']).out.startsWith('ripgrep 14.1.0'),
  };
}

function startServer(stderrPath) {
  const child = spawn(BASE.gem, ['serve', `--app-path=${BASE.checkout}`], { cwd: BASE.checkout, env: serverEnv(), stdio: ['pipe', 'pipe', 'pipe'] });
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
  const stop = () => new Promise((done) => {
    child.once('exit', () => { sink.end(); done(); });
    child.kill('SIGTERM');
    setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* already exited */ } done(); }, 10000).unref();
  });
  return { child, stderr, request, notify, stop };
}

const STATIC_BOOT = /App boot failed|static tier active|Serving static analysis/;

export async function preflight({ evidenceDir }) {
  mkdirSync(evidenceDir, { recursive: true });
  const record = { schema: 'real-base-preflight-v1', base_sha: BASE.sha, checkout: BASE.checkout, stages: {}, search_calls_made: 0, tools_call_count: 0 };
  record.stages.local = localChecks();
  const localFailed = Object.entries(record.stages.local).filter(([, ok]) => ok !== true).map(([k]) => k);
  record.stages.local_failed = localFailed;
  if (localFailed.length) return finish(record, evidenceDir, 'preflight_failed', 'local_checks', null);

  const startedAt = Date.now();
  const server = startServer(join(evidenceDir, 'server-stderr.log'));
  try {
    const deadline = Date.now() + BASE.boot_wait_ms;
    while (Date.now() < deadline && !server.stderr.some((l) => l.includes('MCP server started'))) {
      await new Promise((r) => { setTimeout(r, 200); });
    }
    const booted = server.stderr.some((l) => l.includes('MCP server started'));
    record.stages.boot = {
      started: booted,
      boot_ms: Date.now() - startedAt,
      static_boot_lines: server.stderr.filter((l) => STATIC_BOOT.test(l)),
      stderr_lines: server.stderr.length,
    };
    if (!booted) return finish(record, evidenceDir, 'preflight_failed', 'boot_not_started', server);
    if (record.stages.boot.static_boot_lines.length) return finish(record, evidenceDir, 'preflight_failed', 'static_tier_at_boot', server);

    await server.request('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'rfe-e-real-base-preflight', version: '1' } }, 180000);
    server.notify('notifications/initialized', {});
    // Exactly one tools/call in this preflight: the tier probe. Its arguments are the same ones the v2.2.1 tier probe uses.
    record.tools_call_count = 1;
    let probe;
    try {
      probe = await server.request('tools/call', { name: 'rails_runtime_info', arguments: { detail: 'summary', section: 'connections' } }, BASE.call_timeout_ms);
    } catch (err) {
      probe = { timeout: err.message };
    }
    const tier = tierOfProbe(probe);
    record.stages.tier_probe = {
      tier,
      has_result: Boolean(probe.result),
      is_error: probe.result?.isError ?? null,
      first_line: textOfResponse(probe).split('\n')[0].slice(0, 80),
      error: probe.timeout ?? probe.error?.message ?? null,
    };
    writeFileSync(join(evidenceDir, 'tier-probe-raw.json'), `${JSON.stringify(probe, null, 2)}\n`);
    const stderrAfter = server.stderr.filter((l) => STATIC_BOOT.test(l));
    record.stages.static_stderr_after_probe = stderrAfter.length;
    if (tier !== 'served') return finish(record, evidenceDir, 'preflight_failed', `tier_${tier}`, server);
    if (stderrAfter.length) return finish(record, evidenceDir, 'preflight_failed', 'static_stderr_after_probe', server);
    return finish(record, evidenceDir, 'served', null, server);
  } finally {
    await server.stop();
    record.stages.post_run_worktree = run('git', ['status', '--porcelain', '--ignored']).out.split('\n').filter(Boolean);
    writeFileSync(join(evidenceDir, 'preflight-summary.json'), `${JSON.stringify(record, null, 2)}\n`);
  }
}

function finish(record, evidenceDir, result, reason, _server) {
  record.result = result;
  record.reason = reason;
  record.runtime_identity = {
    ruby: run('ruby', ['-v']).out,
    bundler: run('bundle', ['-v']).out,
    rails_ai_context: run(BASE.gem, ['version']).out,
    rg: run('rg', ['--version']).out.split('\n')[0],
    bundle_path: BASE.bundle_path,
    env: { RAILS_AI_CONTEXT_BOOT_TIMEOUT: BASE.boot_timeout_seconds, BUNDLE_FROZEN: 'true' },
  };
  writeFileSync(join(evidenceDir, 'preflight-summary.json'), `${JSON.stringify(record, null, 2)}\n`);
  return record;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const evidenceDir = resolve(process.argv[process.argv.indexOf('--evidence') + 1]);
  preflight({ evidenceDir })
    .then((record) => {
      console.log(JSON.stringify({ result: record.result, reason: record.reason, tools_call_count: record.tools_call_count, search_calls_made: record.search_calls_made, tier: record.stages.tier_probe?.tier ?? null, boot_ms: record.stages.boot?.boot_ms ?? null, local_failed: record.stages.local_failed }, null, 2));
      process.exitCode = record.result === 'served' ? 0 : 2;
    })
    .catch((err) => { console.error(`PREFLIGHT ERROR: ${err.message}`); process.exitCode = 1; });
}
