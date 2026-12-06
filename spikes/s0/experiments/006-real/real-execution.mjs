// The plan execution core. It drives a server it is given, and it has no authorization logic of its own. It is reached only
// through a verified start path: the live path (real-live.mjs) after consumption, or the test transport (real-test-seam.mjs).
// Order: boot, initialize, exactly one tier probe, then the planned rails_search_code calls in order, with no retry. A
// transport error, a static reply or a static stderr line stops the remaining calls at once. Raw records are written in the
// scorer's format. No response text is printed.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { planRun, textOfResponse } from '../005-scope-v2/runner-logic-v221.mjs';
import { expectedPlan } from './real-plan.mjs';

const BOOT_READY = 'MCP server started';
const STATIC_BOOT = /App boot failed|static tier active|Serving static analysis/;
const STATIC_REPLY = /\[UNAVAILABLE: static tier\]|\[STATIC\]/;
const PROBE = { name: 'rails_runtime_info', arguments: { detail: 'summary', section: 'connections' } };
const INIT = { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'rfe-e-real-runner', version: '1' } };
const INIT_TIMEOUT_MS = 180000;
const BOOT_POLL_MS = 200;

export const stopWith = (status, stop, detail) => { status.stop = stop; status.stop_detail = detail; return status; };

export async function waitForBoot(server, waitMs) {
  const deadline = Date.now() + waitMs;
  while (Date.now() < deadline && !server.stderr.some((line) => line.includes(BOOT_READY))) {
    await new Promise((resolve) => { setTimeout(resolve, BOOT_POLL_MS); });
  }
  return server.stderr.some((line) => line.includes(BOOT_READY));
}

async function tierProbe(server, timeoutMs) {
  try {
    return await server.request('tools/call', { name: PROBE.name, arguments: PROBE.arguments }, timeoutMs);
  } catch (err) {
    return { timeout: err.message };
  }
}

// A transport failure, a static reply, or a static stderr line since the last call stops the remaining calls at once.
export function runtimeStop({ error, response, since }) {
  if (error || response?.error || !response?.result) return { kind: 'transport_error', detail: error ?? response?.error?.message ?? 'missing result' };
  if (STATIC_REPLY.test(textOfResponse(response))) return { kind: 'static_tier_reply', detail: 'reply carries the static-tier marker' };
  if (since.some((line) => STATIC_BOOT.test(line))) return { kind: 'static_stderr', detail: 'static line on stderr since the last call' };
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
export async function runPlanOverTransport({ server, groundTruth, rawDir, status, bootWaitMs, callTimeoutMs }) {
  const plan = expectedPlan(groundTruth);
  const booted = await waitForBoot(server, bootWaitMs);
  if (server.stderr.some((line) => STATIC_BOOT.test(line))) return stopWith(status, 'preflight_failed', 'static_tier_at_boot');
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

export const newRunStatus = (groundTruth) => ({
  schema: 'real-run-status-v1',
  calls_planned: expectedPlan(groundTruth).length,
  calls_made: 0,
  stop: null,
  stop_arm: null,
  stop_detail: null,
  preflight: null,
});
