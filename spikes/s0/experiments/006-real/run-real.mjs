#!/usr/bin/env node
// E-REAL runner. Orchestration over an injected stdio server. Fails closed at every step.
// Order, with zero server starts and zero search calls on any refusal:
//   1. identity: matrix, ground truth and oracle against their pins and the derivation (real-plan.mjs);
//   2. gate: the execution gate (real-gate.mjs), supplied by the caller; the default refuses;
//   3. local checks, supplied by the caller; the default refuses;
//   4. boot, initialize, exactly one tier probe, then the planned rails_search_code calls in order, no retry.
// A transport error, static reply or static stderr line stops the run. Raw records go to a git-ignored directory in the
// scorer's format. No response text is printed. The live CLI runs only with --run AND a gate that passes.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startStdioServer } from './real-stdio.mjs';
import { planRun, textOfResponse } from '../005-scope-v2/runner-logic-v221.mjs';
import { expectedPlan, identityProblems } from './real-plan.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const BOOT_READY = 'MCP server started';
const STATIC_BOOT = /App boot failed|static tier active|Serving static analysis/;
const STATIC_REPLY = /\[UNAVAILABLE: static tier\]|\[STATIC\]/;
const PROBE = { name: 'rails_runtime_info', arguments: { detail: 'summary', section: 'connections' } };
const INIT = { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'rfe-e-real-runner', version: '1' } };
const INIT_TIMEOUT_MS = 180000;
const BOOT_POLL_MS = 200;
const REFUSE_NO_GATE = () => ['no execution gate supplied'];
const REFUSE_NO_LOCAL = () => false;

const stopWith = (status, stop, detail) => { status.stop = stop; status.stop_detail = detail; return status; };

async function waitForBoot(server, waitMs) {
  const deadline = Date.now() + waitMs;
  while (Date.now() < deadline && !server.stderr.some((l) => l.includes(BOOT_READY))) {
    await new Promise((r) => { setTimeout(r, BOOT_POLL_MS); });
  }
  return server.stderr.some((l) => l.includes(BOOT_READY));
}

async function tierProbe(server, timeoutMs) {
  try {
    return await server.request('tools/call', { name: PROBE.name, arguments: PROBE.arguments }, timeoutMs);
  } catch (err) {
    return { timeout: err.message };
  }
}

// A transport failure, a static reply, or a static stderr line since the last call stops the remaining calls at once.
function runtimeStop({ error, response, since }) {
  if (error || response?.error || !response?.result) return { kind: 'transport_error', detail: error ?? response?.error?.message ?? 'missing result' };
  if (STATIC_REPLY.test(textOfResponse(response))) return { kind: 'static_tier_reply', detail: 'reply carries the static-tier marker' };
  if (since.some((l) => STATIC_BOOT.test(l))) return { kind: 'static_stderr', detail: 'static line on stderr since the last call' };
  return null;
}

async function runPlan({ server, plan, rawDir, status, callTimeoutMs }) {
  let mark = server.stderr.length;
  for (const step of plan) {
    const startedAt = new Date().toISOString();
    let response = null;
    let error = null;
    try {
      response = await server.request('tools/call', { name: step.tool, arguments: step.arguments }, callTimeoutMs);
    } catch (err) {
      error = err.message;
    }
    status.calls_made += 1;
    const record = { seq: step.seq, name: step.name, method: 'tools/call', tool: step.tool, arguments: step.arguments, startedAt, error, response };
    writeFileSync(join(rawDir, `${step.seq}-${step.name}.json`), `${JSON.stringify(record, null, 2)}\n`);
    const since = server.stderr.slice(mark);
    mark = server.stderr.length;
    const stop = runtimeStop({ error, response, since });
    if (stop) {
      status.stop = stop.kind;
      status.stop_arm = step.name;
      status.stop_detail = stop.detail;
      return;
    }
  }
}

// Boot, initialize, one tier probe, then the plan. Every failure path returns before any search call.
async function drive({ server, plan, rawDir, status, bootWaitMs, callTimeoutMs }) {
  const booted = await waitForBoot(server, bootWaitMs);
  if (server.stderr.some((l) => STATIC_BOOT.test(l))) return stopWith(status, 'preflight_failed', 'static_tier_at_boot');
  if (!booted) return stopWith(status, 'preflight_failed', 'boot_not_started');
  try {
    await server.request('initialize', INIT, INIT_TIMEOUT_MS);
  } catch {
    return stopWith(status, 'preflight_failed', 'initialize_failed');
  }
  server.notify('notifications/initialized', {});
  const probe = await tierProbe(server, callTimeoutMs);
  writeFileSync(join(rawDir, 'preflight-runtime-info.json'), `${JSON.stringify({ name: 'preflight-runtime-info', tool: PROBE.name, response: probe }, null, 2)}\n`);
  const decision = planRun({ localPassed: true, bootPassed: true, probe });
  status.preflight = decision;
  if (!decision.searchCallsAllowed) return stopWith(status, decision.stop, decision.reason);
  await runPlan({ server, plan, rawDir, status, callTimeoutMs });
  return status;
}

// Runs the plan against serverSpec ({ command, args, cwd, env }). Returns the run status.
// gate() returns a list of problems, and an empty list passes. localChecks() returns true when the local checks pass.
// Both default to refusal, so a caller that supplies neither cannot start the server.
export async function runReal({
  rawDir, groundTruth, matrix, oracle, gate = REFUSE_NO_GATE, localChecks = REFUSE_NO_LOCAL,
  serverSpec, bootWaitMs, callTimeoutMs,
}) {
  mkdirSync(rawDir, { recursive: true });
  const plan = expectedPlan(groundTruth);
  const status = { schema: 'real-run-status-v1', calls_planned: plan.length, calls_made: 0, stop: null, stop_arm: null, stop_detail: null, preflight: null };
  let server = null;
  try {
    const identity = identityProblems({ matrix, groundTruth, oracle });
    if (identity.length) return stopWith(status, 'identity_refused', identity.join('; '));
    let gateIssues;
    try {
      gateIssues = gate();
    } catch (err) {
      return stopWith(status, 'gate_refused', `gate error: ${err.message}`);
    }
    if (gateIssues.length) return stopWith(status, 'gate_refused', gateIssues.join('; '));
    if (!localChecks()) return stopWith(status, 'preflight_failed', 'local_checks');
    server = startStdioServer({ ...serverSpec, stderrPath: join(rawDir, 'server-stderr.log') });
    await drive({ server, plan, rawDir, status, bootWaitMs, callTimeoutMs });
    return status;
  } finally {
    if (server) await server.stop();
    writeFileSync(join(rawDir, 'run-status.json'), `${JSON.stringify(status, null, 2)}\n`);
  }
}

// Live CLI. Needs --run AND a passing execution gate. Anything else exits before any local check or server start.
const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  if (!process.argv.includes('--run')) {
    console.error('refused: E-REAL execution needs --run AND an approved freeze that passes the gate. --run alone does not authorise execution.');
    process.exitCode = 3;
  } else {
    const { BASE, serverEnv, localChecks: runLocalChecks } = await import('./preflight-real-base.mjs');
    const { liveGateProblems, FREEZE_PATH, S0_ROOT, WORK_REL } = await import('./real-gate.mjs');
    const rawDir = resolve(process.argv[process.argv.indexOf('--raw') + 1]);
    const matrix = JSON.parse(readFileSync(join(HERE, 'call-matrix-real.json'), 'utf8'));
    const groundTruth = JSON.parse(readFileSync(join(HERE, 'real-ground-truth.json'), 'utf8'));
    const oracle = JSON.parse(readFileSync(join(HERE, 'real-oracle-base.json'), 'utf8'));
    const status = await runReal({
      rawDir, groundTruth, matrix, oracle,
      gate: () => liveGateProblems({ freezePath: FREEZE_PATH, root: S0_ROOT, checkout: BASE.checkout, base: BASE.sha }),
      localChecks: () => {
        const local = runLocalChecks();
        writeFileSync(join(rawDir, 'local-checks.json'), `${JSON.stringify(local, null, 2)}\n`);
        return Object.values(local).every((v) => v === true);
      },
      bootWaitMs: BASE.boot_wait_ms,
      callTimeoutMs: BASE.call_timeout_ms,
      serverSpec: { command: BASE.gem, args: ['serve', `--app-path=${BASE.checkout}`], cwd: BASE.checkout, env: serverEnv() },
    });
    console.log(JSON.stringify({ stop: status.stop, stop_detail: status.stop_detail, calls_planned: status.calls_planned, calls_made: status.calls_made }, null, 2));
    const refused = status.stop === 'gate_refused' || status.stop === 'identity_refused';
    process.exitCode = refused ? 4 : (status.stop === null && status.calls_made === status.calls_planned ? 0 : 2);
  }
}
