// E-SCOPE v2.2.1 regression tests. Run: node --test test-scope-v221.mjs
// The runner tests drive the real runScope() with a fake server. No upstream call is made by any test.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tierOfProbe, planRun, consistencyProblems } from './runner-logic-v221.mjs';
import { runScope, RUNTIME } from './run-scope-v221.mjs';
import { RUNTIME as RUNTIME_V22 } from './run-scope-v22.mjs';
import { scoreRunV221 } from './score-scope-v221.mjs';
import { loadRecordList } from './run-score-scope-v221.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const probePlan = JSON.parse(readFileSync(join(HERE, 'probe-plan.json'), 'utf8'));
const plan = JSON.parse(readFileSync(join(HERE, 'plan.json'), 'utf8'));
const truth = JSON.parse(readFileSync(join(HERE, 'ground-truth-scope-v2.yml'), 'utf8'));
const CAPTURES_RAW = join(HERE, '..', '..', 'captures', 'raw');
const pad = (n) => String(n).padStart(3, '0');

const text = (t, isError = false) => ({ result: { content: [{ type: 'text', text: t }], isError } });
const SERVED = text('# Runtime Info\n\n## Connection Pool\n\n_counts_');
const STATIC_PROBE = text('[UNAVAILABLE: static tier] Live runtime state requires a booted Rails app (static tier active: x).');
const searchOk = (n) => text(`**1 match**, showing 1\nx.rb:${n}: a`);

// A record-list entry in the shape loadRecordList() produces. position is 1-based, so seq is the plan position.
const entryFor = (step, record, position = plan.indexOf(step) + 1) => ({ seq: pad(position), name: step.id ?? step.name, arguments: step.args ?? step.arguments, record });

// ---------- pure rules ----------
describe('tierOfProbe (v2.2.1): only a valid served-runtime result is served', () => {
  test('a valid served result is served', () => assert.equal(tierOfProbe(SERVED), 'served'));
  test('a static marker is static, even when the reply is not flagged as an error', () => assert.equal(tierOfProbe(STATIC_PROBE), 'static'));
  test('an error flag with arbitrary text is never served', () => {
    assert.equal(tierOfProbe(text('# Runtime Info\n\nanything', true)), 'unknown');
    assert.equal(tierOfProbe(text('hello world', true)), 'unknown');
  });
  test('an error reply without the expected heading is unknown', () => assert.equal(tierOfProbe(text('hello world')), 'unknown'));
  test('missing result, JSON-RPC error and timeout are unknown', () => {
    assert.equal(tierOfProbe(undefined), 'unknown');
    assert.equal(tierOfProbe({ error: { message: 'Tool not found' } }), 'unknown');
    assert.equal(tierOfProbe({ timeout: 'timeout tools/call after 120000ms' }), 'unknown');
  });
});

describe('planRun (v2.2.1): every failure path makes zero search calls', () => {
  test('a timeout is recorded as probe_timeout', () => {
    assert.deepEqual(planRun({ localPassed: true, bootPassed: true, probe: { timeout: 'timeout' } }).stop, 'probe_timeout');
    assert.equal(planRun({ localPassed: true, bootPassed: true, probe: { timeout: 'timeout' } }).searchCallsAllowed, false);
  });
  test('a static probe, an unknown probe, and failed local or boot checks all block search', () => {
    assert.equal(planRun({ localPassed: true, bootPassed: true, probe: STATIC_PROBE }).stop, 'static_tier_detected');
    assert.equal(planRun({ localPassed: true, bootPassed: true, probe: text('x') }).stop, 'probe_unavailable');
    assert.equal(planRun({ localPassed: false, bootPassed: true, probe: SERVED }).searchCallsAllowed, false);
    assert.equal(planRun({ localPassed: true, bootPassed: false, probe: SERVED }).searchCallsAllowed, false);
  });
  test('only a served probe after passing checks allows search', () => {
    assert.deepEqual(planRun({ localPassed: true, bootPassed: true, probe: SERVED }), { stop: null, reason: null, searchCallsAllowed: true });
  });
});

describe('consistency (v2.2.1): position, name, seq and arguments must match the plan', () => {
  const list = (steps) => steps.map((s, i) => ({ seq: pad(i + 1), name: s.id ?? s.name, arguments: s.args ?? s.arguments }));
  const planned = list(plan);
  const status = (calls_made, stop = null, stop_arm = null) => ({ calls_planned: 19, calls_made, stop, stop_arm });
  test('the planned list itself is consistent', () => {
    assert.deepEqual(consistencyProblems({ plan, runStatus: status(19), recordList: planned }), []);
  });
  test('a partial run with no runner stop is a problem', () => {
    const p = consistencyProblems({ plan, runStatus: status(18), recordList: planned.slice(0, 18) });
    assert.ok(p.includes('partial run with no runner stop'));
  });
  test('a status count that disagrees with the record list is a problem', () => {
    const p = consistencyProblems({ plan, runStatus: status(19), recordList: planned.slice(0, 18) });
    assert.ok(p.some((x) => x.startsWith('calls_made 19 differs')));
  });
  test('one duplicated request and one missing request are never consistent', () => {
    const dup = planned.map((e, i) => (i === 7 ? { ...planned[6], seq: pad(8) } : e));  // SC-07 twice, SC-08 absent
    const p = consistencyProblems({ plan, runStatus: status(19), recordList: dup });
    assert.ok(p.includes('position 8 is SC-07, planned SC-08'));
  });
  test('the right name with the wrong arguments is a problem', () => {
    const wrong = planned.map((e, i) => (i === 6 ? { ...e, arguments: planned[7].arguments } : e));  // SC-07 with SC-08's arguments
    const p = consistencyProblems({ plan, runStatus: status(19), recordList: wrong });
    assert.ok(p.includes('position 7 (SC-07) arguments differ from the plan'));
  });
  test('a sequence gap is a problem', () => {
    const gap = planned.map((e, i) => (i === 4 ? { ...e, seq: pad(7) } : e));
    const p = consistencyProblems({ plan, runStatus: status(19), recordList: gap });
    assert.ok(p.includes('position 5 has seq 007'));
  });
  test('records out of planned order are a problem', () => {
    const shuffled = [planned[1], planned[0], ...planned.slice(2)];
    assert.ok(consistencyProblems({ plan, runStatus: status(19), recordList: shuffled }).some((x) => x.startsWith('position 1 is')));
  });
  test('a consistent runtime stop has no problems', () => {
    const p = consistencyProblems({ plan, runStatus: status(3, 'runtime_mode_failure', 'SC-03'), recordList: planned.slice(0, 3) });
    assert.deepEqual(p, []);
  });
});

// ---------- runner, through the real runScope() with a fake server ----------
function fakeServer({ tier = async () => SERVED, search = (n) => searchOk(n), initFails = false } = {}) {
  let searches = 0;
  return {
    stderr: ['[rails-ai-context] MCP server started (stdio transport)'],
    sink: { end() {} },
    child: { kill() {} },
    notify() {},
    get searches() { return searches; },
    async request(method, params) {
      if (method === 'initialize') { if (initFails) throw new Error('timeout initialize'); return { result: {} }; }
      if (params.name === 'rails_runtime_info') return tier();
      searches += 1;
      return search(searches);
    },
  };
}
const deps = (server, boot = async () => ({ started: true, boot_ms: 1, static_lines: [] })) => ({
  localChecks: () => ({ fixture_head_is_revision: true, fixture_tracked_clean: true, no_banner_text_in_tracked_rb: true, ruby_3_4_9: true, bundler_2_6_9: true, bundle_check: true, gem_5_39_1: true, gem_sha256_matches: true }),
  waitForBoot: boot,
  startServer: () => server,
});
async function withRawDir(fn) {
  const dir = mkdtempSync(join(CAPTURES_RAW, 'test-v221-'));
  try { return await fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}

describe('runScope (v2.2.1), real runner with a fake server', () => {
  test('a tier-probe timeout is recorded as probe_timeout with zero search calls', () => withRawDir(async (dir) => {
    const server = fakeServer({ tier: async () => { throw new Error('timeout tools/call after 120000ms'); } });
    const status = await runScope({ plan: probePlan, rawDir: dir, deps: deps(server) });
    assert.equal(status.stop, 'probe_timeout');
    assert.equal(status.calls_made, 0);
    assert.equal(server.searches, 0);
    assert.ok(existsSync(join(dir, 'run-status-v221.json')));
  }));
  test('a static tier probe stops before search', () => withRawDir(async (dir) => {
    const server = fakeServer({ tier: async () => STATIC_PROBE });
    const status = await runScope({ plan: probePlan, rawDir: dir, deps: deps(server) });
    assert.deepEqual([status.stop, server.searches], ['static_tier_detected', 0]);
  }));
  test('a malformed or error-flagged probe stops before search', () => withRawDir(async (dir) => {
    const server = fakeServer({ tier: async () => text('# Runtime Info', true) });
    const status = await runScope({ plan: probePlan, rawDir: dir, deps: deps(server) });
    assert.deepEqual([status.stop, server.searches], ['probe_unavailable', 0]);
  }));
  test('an initialize timeout is a preflight failure with zero search calls', () => withRawDir(async (dir) => {
    const server = fakeServer({ initFails: true });
    const status = await runScope({ plan: probePlan, rawDir: dir, deps: deps(server) });
    assert.deepEqual([status.stop, status.stop_detail, server.searches], ['preflight_failed', 'initialize_failed', 0]);
  }));
  test('a failed boot is a preflight failure with zero search calls', () => withRawDir(async (dir) => {
    const server = fakeServer();
    const status = await runScope({ plan: probePlan, rawDir: dir, deps: deps(server, async () => ({ started: true, boot_ms: 1, static_lines: ['App boot failed'] })) });
    assert.deepEqual([status.stop, status.stop_detail, server.searches], ['preflight_failed', 'boot_checks', 0]);
  }));
  test('preflight-only with a served probe makes no search call', () => withRawDir(async (dir) => {
    const server = fakeServer();
    const status = await runScope({ plan: probePlan, rawDir: dir, preflightOnly: true, deps: deps(server) });
    assert.deepEqual([status.stop, server.searches], ['preflight_only', 0]);
  }));
  test('a served run makes all 19 calls and no stop', () => withRawDir(async (dir) => {
    const server = fakeServer();
    const status = await runScope({ plan: probePlan, rawDir: dir, deps: deps(server) });
    assert.deepEqual([status.stop, status.calls_made, server.searches], [null, 19, 19]);
  }));
  test('a static response stops the remaining calls at once', () => withRawDir(async (dir) => {
    const server = fakeServer({ search: (n) => (n === 3 ? text('_[STATIC] App boot failed (x)._') : searchOk(n)) });
    const status = await runScope({ plan: probePlan, rawDir: dir, deps: deps(server) });
    assert.deepEqual([status.stop, status.stop_arm, status.calls_made, server.searches], ['runtime_mode_failure', 'SC-03', 3, 3]);
  }));
  test('a transport error records the failure and makes no retry', () => withRawDir(async (dir) => {
    const server = fakeServer({ search: (n) => { if (n === 2) throw new Error('socket closed'); return searchOk(n); } });
    const status = await runScope({ plan: probePlan, rawDir: dir, deps: deps(server) });
    assert.deepEqual([status.stop, status.calls_made, server.searches], ['transport_error', 2, 2]);
  }));
  test('after a served run, the raw record list and the status agree on disk', () => withRawDir(async (dir) => {
    const server = fakeServer();
    const status = await runScope({ plan: probePlan, rawDir: dir, deps: deps(server) });
    const scored = scoreRunV221({ plan, recordList: loadRecordList(dir), truth, runStatus: status });
    assert.deepEqual(scored.consistency_problems, []);
  }));
});

describe('scorer (v2.2.1): an inconsistent or partial run cannot be a GO', () => {
  const synth = (a, e) => {
    if (a.kind === 'refusal_not_found') return `Path not found: ${a.args.path}. Top-level directories: app, bin`;
    if (a.kind === 'refusal_not_allowed') return `Path not allowed: ${a.args.path}`;
    if (a.kind === 'negative') return `No results found for '${a.args.pattern}' in ${e.label}.`;
    if (a.kind === 'positive') {
      const n = e.entries.length;
      return `**${n === 1 ? '1 match' : `${n} matches`}**${a.args.path ? ` in ${a.args.path}` : ''}, showing ${n}\n${e.entries.map((x) => `${x.path}:${x.line}: s`).join('\n')}`;
    }
    const hint = e.hint ? `\n_Showing ${e.hint.from}-${e.hint.to} of 200+ lines. Use offset:${e.hint.next} for next page._` : '';
    return `**200+ matches - first 200 lines scanned**${e.label ? ` in ${e.label}` : ''}, showing ${e.header.shown}\n${e.entries.map((x) => `${x.path}:${x.line}: s`).join('\n')}${hint}`;
  };
  const armRecord = (a) => {
    const e = truth.arms.find((x) => x.id === (a.baseline ?? a.id));
    const body = a.kind === 'determinism' ? synth(plan.find((p) => p.id === a.baseline), truth.arms.find((x) => x.id === a.baseline)) : synth(a, e);
    return { name: a.id, arguments: a.args, response: text(body, a.kind === 'refusal_not_allowed') };
  };
  // The planned list with valid records for every planned call, in order.
  const fullList = () => plan.map((a, i) => entryFor(a, armRecord(a), i + 1));
  const fullStatus = { calls_planned: 19, calls_made: 19, stop: null, stop_arm: null };

  test('a complete, consistent, valid run scores GO', () => {
    const out = scoreRunV221({ plan, recordList: fullList(), truth, runStatus: fullStatus });
    assert.equal(out.result, 'GO', JSON.stringify(out.arms.filter((r) => r.status !== 'pass').map((r) => [r.id, r.reasons])));
  });
  test('18 of 19 records with a matching status and no runner stop is INCONCLUSIVE', () => {
    const out = scoreRunV221({ plan, recordList: fullList().slice(0, 18), truth, runStatus: { calls_planned: 19, calls_made: 18, stop: null, stop_arm: null } });
    assert.deepEqual([out.result, out.stop], ['INCONCLUSIVE', 'consistency_failed']);
  });
  test('a status that claims 19 calls with a missing record is INCONCLUSIVE', () => {
    const out = scoreRunV221({ plan, recordList: fullList().slice(0, 18), truth, runStatus: fullStatus });
    assert.equal(out.result, 'INCONCLUSIVE');
  });
  test('19 calls with one duplicated request and one missing request never qualify for GO', () => {
    const list = fullList().map((e, i) => (i === 7 ? { ...fullList()[6], seq: pad(8) } : e));  // SC-07 twice, SC-08 absent
    const out = scoreRunV221({ plan, recordList: list, truth, runStatus: fullStatus });
    assert.deepEqual([out.result, out.stop], ['INCONCLUSIVE', 'consistency_failed']);
    assert.ok(out.consistency_problems.includes('position 8 is SC-07, planned SC-08'));
  });
  test('a correct name with the wrong arguments never qualifies for GO', () => {
    const list = fullList().map((e, i) => (i === 6 ? { ...e, arguments: fullList()[7].arguments } : e));
    const out = scoreRunV221({ plan, recordList: list, truth, runStatus: fullStatus });
    assert.equal(out.result, 'INCONCLUSIVE');
    assert.ok(out.consistency_problems.some((p) => p.includes('arguments differ')));
  });
  test('a runtime stop is kept as the stop reason, with a consistent record list', () => {
    const list = plan.slice(0, 3).map((a, i) => entryFor(a, { name: a.id, arguments: a.args, response: text('_[STATIC] App boot failed (x)._') }, i + 1));
    const out = scoreRunV221({ plan, recordList: list, truth, runStatus: { calls_planned: 19, calls_made: 3, stop: 'runtime_mode_failure', stop_arm: 'SC-03' } });
    assert.deepEqual([out.result, out.stop, out.consistency_problems], ['INCONCLUSIVE', 'runtime_mode_failure', []]);
  });
});

describe('frozen v2.2 runtime is carried over unchanged', () => {
  test('v2.2.1 declares the same runtime as the frozen v2.2 runner', () => {
    assert.deepEqual(RUNTIME, RUNTIME_V22);
  });
});
