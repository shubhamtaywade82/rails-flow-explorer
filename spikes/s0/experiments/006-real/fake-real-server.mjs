#!/usr/bin/env node
// Test-side fake of the rails-ai-context stdio server, for the E-REAL end-to-end test only. It answers the two tools the
// runner uses, from the base oracle's visible rows (through the test fixtures), and appends each tools/call it receives to
// FAKE_LOG. It contacts no upstream server. FAKE_MODE selects one failure; FAKE_TARGET is the 1-based plan position it applies to:
//   conforming (default), wrong_identity, error_flag, transport, static_probe, static_boot.
import { appendFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { expectedPlan } from './real-plan.mjs';
import { groundTruth, replyFor, rowsOfCall } from './real-fixtures.mjs';

const MODE = process.env.FAKE_MODE ?? 'conforming';
const TARGET = Number(process.env.FAKE_TARGET ?? 0);
const LOG = process.env.FAKE_LOG;
const plan = expectedPlan(groundTruth);

if (MODE === 'static_boot') process.stderr.write('App boot failed: fake static tier\n');
process.stderr.write('MCP server started\n');

const send = (msg) => process.stdout.write(`${JSON.stringify(msg)}\n`);
const result = (id, text, isError = false) => send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text }], isError } });
const planCallFor = (args) => plan.find((c) => c.arguments.pattern === args.pattern && c.arguments.path === args.path);

function probeReply(id) {
  if (MODE === 'static_probe') return result(id, '# Runtime Info\n[UNAVAILABLE: static tier] fake');
  return result(id, '# Runtime Info\n\nconnections: ok');
}

function searchReply(id, args) {
  const call = planCallFor(args);
  if (!call) return send({ jsonrpc: '2.0', id, error: { code: -32602, message: 'arguments are not in the plan' } });
  const atTarget = Number(call.seq) === TARGET;
  if (atTarget && MODE === 'transport') return send({ jsonrpc: '2.0', id, error: { code: -32000, message: 'fake transport refusal' } });
  const text = replyFor(call, rowsOfCall(call));
  if (atTarget && MODE === 'wrong_identity') return result(id, text.replace(/^# Search: `.*`$/m, '# Search: `zzz`'));
  if (atTarget && MODE === 'error_flag') return result(id, text, true);
  return result(id, text);
}

createInterface({ input: process.stdin }).on('line', (line) => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (msg.method === 'initialize') {
    return send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2024-11-05', capabilities: {}, serverInfo: { name: 'fake', version: '0' } } });
  }
  if (msg.method !== 'tools/call') return;   // notifications carry no id and need no answer
  if (LOG) appendFileSync(LOG, `${JSON.stringify({ name: msg.params.name, arguments: msg.params.arguments })}\n`);
  if (msg.params.name === 'rails_runtime_info') return probeReply(msg.id);
  if (msg.params.name === 'rails_search_code') return searchReply(msg.id, msg.params.arguments);
  return send({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'unknown tool' } });
});
