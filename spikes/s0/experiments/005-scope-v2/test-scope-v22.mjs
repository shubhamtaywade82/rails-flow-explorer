// E-SCOPE v2.2 regression tests. Run: node --test test-scope-v22.mjs
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scoreDeterminismV22, scoreRunV22 } from './score-scope-v22.mjs';
import { runtimeStopAfterCall, preflightVerdict, tierOfText, staticStderrLines, tierOfRuntimeInfo } from './runner-logic-v22.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const plan = JSON.parse(readFileSync(join(HERE, 'plan.json'), 'utf8'));
const truth = JSON.parse(readFileSync(join(HERE, 'ground-truth-scope-v2.yml'), 'utf8'));
const arm = (id) => plan.find((a) => a.id === id);
const STATIC = '_[STATIC] App boot failed (Bundler::GemNotFound: Could not find 136 gems). Serving static analysis._';
const SERVED = '**200+ matches - first 200 lines scanned**, showing 100\napp/a.rb:1: x';
const rec = (a, text, isError = false) => ({ arguments: a.args, response: { result: { content: [{ type: 'text', text }], isError } } });
const base = (text) => ({ arm: arm('TR-01'), record: rec(arm('TR-01'), text) });

describe('DT-01 is mode-aware (v2.2)', () => {
  const dt = arm('DT-01');
  test('static baseline + static repeat is INCONCLUSIVE, never PASS', () => {
    const out = scoreDeterminismV22(dt, rec(dt, STATIC), base(STATIC));
    assert.deepEqual([out.status, out.reasons], ['inconclusive', ['baseline_static', 'repeat_static']]);
  });
  test('served baseline + static repeat is INCONCLUSIVE', () => {
    const out = scoreDeterminismV22(dt, rec(dt, STATIC), base(SERVED));
    assert.deepEqual([out.status, out.reasons], ['inconclusive', ['repeat_static']]);
  });
  test('static baseline + served repeat is INCONCLUSIVE', () => {
    const out = scoreDeterminismV22(dt, rec(dt, SERVED), base(STATIC));
    assert.deepEqual([out.status, out.reasons], ['inconclusive', ['baseline_static']]);
  });
  test('two valid served responses, byte-identical, PASS', () => {
    const out = scoreDeterminismV22(dt, rec(dt, SERVED), base(SERVED));
    assert.equal(out.status, 'pass');
    assert.equal(out.baseline_raw_sha256, out.raw_sha256);
  });
  test('two served responses that differ FAIL with a raw difference', () => {
    const out = scoreDeterminismV22(dt, rec(dt, SERVED + '\n'), base(SERVED));
    assert.deepEqual([out.status, out.reasons], ['fail', ['raw_response_differs']]);
  });
  test('differing arguments, or a missing repeat, are INCONCLUSIVE', () => {
    const other = { ...dt, args: { ...dt.args, pattern: 'Other' } };
    assert.deepEqual(scoreDeterminismV22(other, rec(other, SERVED), base(SERVED)).reasons, ['baseline_args_differ']);
    assert.equal(scoreDeterminismV22(dt, undefined, base(SERVED)).status, 'inconclusive');
  });
});

describe('runtime stop rule and preflight verdict (v2.2)', () => {
  test('a static response stops the run', () => {
    assert.equal(runtimeStopAfterCall({ text: STATIC, stderrSinceLastCall: [] }), 'static_response');
  });
  test('static stderr since the last call stops the run', () => {
    const stderr = ['[rails-ai-context] App boot failed: x', '[rails-ai-context] static tier active'];
    assert.equal(runtimeStopAfterCall({ text: SERVED, stderrSinceLastCall: stderr }), 'static_stderr');
  });
  test('a served response with clean stderr continues', () => {
    assert.equal(runtimeStopAfterCall({ text: SERVED, stderrSinceLastCall: ['[rails-ai-context] MCP server started'] }), null);
    assert.equal(tierOfText(SERVED), 'served');
    assert.deepEqual(staticStderrLines(['Live reload off']), []);
  });
  test('preflight fails on any unmet check and names it', () => {
    assert.deepEqual(preflightVerdict({ ruby: true, bundle_check: false, served_tier: true }), { passed: false, failed: ['bundle_check'] });
    assert.deepEqual(preflightVerdict({ ruby: true, served_tier: true }), { passed: true, failed: [] });
    assert.equal(preflightVerdict({ ruby: undefined }).passed, false);
  });
});

describe('tier probe (rails_runtime_info, v2.2)', () => {
  test('static refusal is static; served data is served; a missing result is unknown', () => {
    assert.equal(tierOfRuntimeInfo(true, '[UNAVAILABLE: static tier] Live runtime state requires a booted Rails app'), 'static');
    assert.equal(tierOfRuntimeInfo(true, '# Runtime Info\n\n_No runtime data available_'), 'served');
    assert.equal(tierOfRuntimeInfo(false, ''), 'unknown');
  });
});

describe('run-level outcome (v2.2)', () => {
  test('a preflight failure yields INCONCLUSIVE with zero records', () => {
    const out = scoreRunV22({ plan, records: {}, truth, runner: { stop: 'preflight_failed' } });
    assert.deepEqual([out.result, out.stop], ['INCONCLUSIVE', 'preflight_failed']);
  });
  test('a runtime mode failure keeps its stop arm, even when earlier arms were served', () => {
    const records = { 'SC-01': rec(arm('SC-01'), '**1 match**, showing 1\nengines/s0_engine/x.rb:3: a') };
    const out = scoreRunV22({ plan, records, truth, runner: { stop: 'runtime_mode_failure', stop_arm: 'SC-03' } });
    assert.deepEqual([out.result, out.stop, out.stop_arm], ['INCONCLUSIVE', 'runtime_mode_failure', 'SC-03']);
  });
  test('a conforming served run scores GO', () => {
    const records = {};
    for (const a of plan) {
      if (a.kind === 'determinism') continue;
      const e = truth.arms.find((x) => x.id === a.id);
      records[a.id] = rec(a, synthText(a, e), a.kind === 'refusal_not_allowed');
    }
    records['DT-01'] = rec(arm('DT-01'), synthText(arm('TR-01'), truth.arms.find((x) => x.id === 'TR-01')));
    const out = scoreRunV22({ plan, records, truth });
    assert.equal(out.result, 'GO', JSON.stringify(out.arms.filter((r) => r.status !== 'pass').map((r) => [r.id, r.reasons])));
  });
});

// Served text for a planned arm, built from the oracle expectation. Used only for the synthetic GO check.
function synthText(a, e = truth.arms.find((x) => x.id === a.id)) {
  const rows = (es) => es.map((x) => `${x.path}:${x.line}: src`).join('\n');
  if (a.kind === 'refusal_not_found') return `Path not found: ${a.args.path}. Top-level directories: app, bin`;
  if (a.kind === 'refusal_not_allowed') return `Path not allowed: ${a.args.path}`;
  if (a.kind === 'negative') return `No results found for '${a.args.pattern}' in ${e.label}.`;
  if (a.kind === 'positive') {
    const n = e.entries.length;
    return `**${n === 1 ? '1 match' : `${n} matches`}**${a.args.path ? ` in ${a.args.path}` : ''}, showing ${n}\n${rows(e.entries)}`;
  }
  const hint = e.hint ? `\n_Showing ${e.hint.from}-${e.hint.to} of 200+ lines. Use offset:${e.hint.next} for next page._` : '';
  return `**200+ matches - first 200 lines scanned**${e.label ? ` in ${e.label}` : ''}, showing ${e.header.shown}\n${rows(e.entries)}${hint}`;
}
