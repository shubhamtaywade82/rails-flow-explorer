// E-SCOPE v2 regression tests. Run: node --test test-scope.mjs
// Grammar strings are taken from the gem's formatting code (tools/search_code.rb, tools/base_tool.rb) as cited in lib-scope.mjs.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { callOf, parseScopeText, sameArgs, shapeErrorOf } from './lib-scope.mjs';
import { scoreArm, scoreDeterminism, gate, scoreRun, discoveryStateOf } from './score-scope.mjs';
import { CAP, REVISION, assertFixtureAssumptions, budgetFor, buildGroundTruth, expectedFor, isExcluded, rowsFor } from './oracle-scope.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURE = process.env.S0_FIXTURE ?? '/home/user/expense_pro-s0-fixture';
const haveFixture = existsSync(join(FIXTURE, '.git'));
const planArm = (id) => JSON.parse(readFileSync(join(HERE, 'plan.json'), 'utf8')).find((a) => a.id === id);

const rec = (arm, text, isError = false) => ({
  arguments: arm.args,
  response: { result: { content: [{ type: 'text', text }], isError } },
});
const entriesText = (n, path = 'app/x.rb') => Array.from({ length: n }, (_, i) => `${path.replace('x', `f${i}`)}:${i + 1}: def call`).join('\n');
const truncHeader = (label) => `**200+ matches - first 200 lines scanned**${label ? ` in ${label}` : ''}, showing 100`;

describe('grammar', () => {
  test('count header with and without a path label', () => {
    assert.deepEqual(parseScopeText('**3 matches** in engines, showing 1').counts, [
      { total: 3, plus: false, scanned: null, label: 'engines', shown: 1 },
    ]);
    assert.deepEqual(parseScopeText('**1 match**, showing 1').counts, [
      { total: 1, plus: false, scanned: null, label: null, shown: 1 },
    ]);
  });

  test('capped header carries the floor marker, scan note and pagination hint', () => {
    const p = parseScopeText(`${truncHeader('app')}\n_Showing 1-100 of 200+ lines. Use offset:100 for next page._`);
    assert.deepEqual(p.counts[0], { total: 200, plus: true, scanned: 200, label: 'app', shown: 100 });
    assert.deepEqual(p.hints, [{ from: 1, to: 100, total: 200, plus: true, next: 100 }]);
  });

  test('empty-result line keeps its label and pattern', () => {
    assert.deepEqual(parseScopeText("No results found for 'EngineThing' in lib.").empties, [{ pattern: 'EngineThing', label: 'lib' }]);
  });

  test('refusal forms are recognised, and the structural footer is ignored', () => {
    const p = parseScopeText('Path not found: app/nope. Top-level directories: app, bin, config\n_Something wrong, missing or failing in rails-ai-context itself');
    assert.equal(p.notFound.length, 1);
    assert.equal(p.unparsed, 0);
    assert.deepEqual(parseScopeText('Path not allowed: ../etc').notAllowed, [{ path: '../etc' }]);
  });

  test('static banner, bare path lines and unregistered lines are detected', () => {
    assert.equal(parseScopeText('_[STATIC] App boot failed_').staticBanner, true);
    assert.equal(parseScopeText('app/x.rb').pathOnly, 1);
    assert.equal(parseScopeText('## app/x.rb (1 match)').unparsed, 1);
  });

  test('shape rules fail closed', () => {
    assert.equal(shapeErrorOf(parseScopeText('**1 match**, showing 1')), 'count_mismatch');
    assert.equal(shapeErrorOf(parseScopeText("No results found for 'a' in app.\napp/x.rb:1: a")), 'empty_with_entries');
    assert.equal(shapeErrorOf(parseScopeText('app/x.rb')), 'path_only_lines');
    assert.equal(shapeErrorOf(parseScopeText('mystery')), 'unparsed_lines');
    assert.equal(shapeErrorOf(parseScopeText('**1 match**, showing 1\nx.rb:1: a\nPath not allowed: x')), 'mixed_forms');
    const hint = '_Showing 1-1 of 2 lines. Use offset:1 for next page._';
    assert.equal(shapeErrorOf(parseScopeText(`${hint}\n${hint}\n**2 matches**, showing 1\nx.rb:1: a`)), 'multiple_hints');
    assert.equal(shapeErrorOf(parseScopeText(`${hint}\n**2 matches**, showing 1\nx.rb:1: a`)), null);
  });
});

describe('call classification', () => {
  const arm = planArm('SC-01');
  test('missing record and argument mismatch are inconclusive', () => {
    assert.equal(callOf(undefined, arm.args).status, 'missing');
    assert.equal(callOf({ arguments: { ...arm.args, pattern: 'Other' }, response: { result: {} } }, arm.args).status, 'arguments_mismatch');
  });
  test('transport errors are inconclusive; tool-level isError is a result', () => {
    assert.equal(callOf({ arguments: arm.args, error: 'boom' }, arm.args).status, 'transport_error');
    assert.equal(callOf({ arguments: arm.args, response: { error: { message: 'x' } } }, arm.args).status, 'transport_error');
    assert.equal(callOf(rec(arm, 'x', true), arm.args).isError, true);
  });
  test('argument comparison ignores key order', () => {
    assert.equal(sameArgs({ pattern: 'a', path: 'app' }, { path: 'app', pattern: 'a' }), true);
  });
});

describe('judges', () => {
  const sc01 = planArm('SC-01');
  const sc03 = planArm('SC-03');
  const mp01 = planArm('MP-01');
  const pt01 = planArm('PT-01');
  const tr01 = planArm('TR-01');
  const tr03 = planArm('TR-03');
  const dt01 = planArm('DT-01');
  const posExp = { kind: 'positive', label: null, entries: [{ path: 'engines/s0_engine/x.rb', line: 3 }] };

  test('positive: exact row and label pass; wrong line fails', () => {
    const ok = `**1 match**, showing 1\nengines/s0_engine/x.rb:3: class EngineThing`;
    assert.equal(scoreArm(sc01, rec(sc01, ok), posExp).status, 'pass');
    const wrong = `**1 match**, showing 1\nengines/s0_engine/x.rb:4: class EngineThing`;
    assert.deepEqual(scoreArm(sc01, rec(sc01, wrong), posExp).reasons, ['entries']);
  });

  test('positive: a duplicated row fails even when the count matches', () => {
    const dup = '**2 matches**, showing 2\nengines/s0_engine/x.rb:3: a\nengines/s0_engine/x.rb:3: a';
    const exp = { ...posExp, entries: [posExp.entries[0], posExp.entries[0]] };
    assert.ok(scoreArm(sc01, rec(sc01, dup), exp).reasons.includes('duplicate_rows'));
  });

  test('positive: an empty-result line where rows were expected is inconclusive or fails, never passes', () => {
    const out = scoreArm(sc01, rec(sc01, "No results found for 'EngineThing' in app."), posExp);
    assert.notEqual(out.status, 'pass');
  });

  test('negative: the requested pattern and the path label must match exactly', () => {
    const exp = { kind: 'negative', label: 'app', entries: [] };
    assert.equal(scoreArm(sc03, rec(sc03, "No results found for 'EngineThing' in app."), exp).status, 'pass');
    assert.deepEqual(scoreArm(sc03, rec(sc03, "No results found for 'EngineThing' in lib."), exp).reasons, ['empty_label']);
    assert.deepEqual(scoreArm(sc03, rec(sc03, "No results found for 'Other' in app."), exp).reasons, ['empty_pattern']);
  });

  test('refusals: not-found is a text response; not-allowed must carry the error flag', () => {
    const nf = { kind: 'refusal_not_found', path: 'app/services/does_not_exist', entries: [] };
    const nfText = 'Path not found: app/services/does_not_exist. Top-level directories: app, bin, config';
    assert.equal(scoreArm(mp01, rec(mp01, nfText), nf).status, 'pass');
    const na = { kind: 'refusal_not_allowed', path: '../etc', entries: [] };
    assert.equal(scoreArm(pt01, rec(pt01, 'Path not allowed: ../etc', true), na).status, 'pass');
    assert.deepEqual(scoreArm(pt01, rec(pt01, 'Path not allowed: ../etc', false), na).reasons, ['expected_error_flag']);
  });

  test('truncated: header, label, shown count, exact rows and hint must all match', () => {
    const exp = { kind: 'truncated', label: null, header: { total: 200, plus: true, scanned: 200, shown: 100 },
      entries: Array.from({ length: 100 }, (_, i) => ({ path: `app/f${i}.rb`, line: i + 1 })),
      hint: { from: 1, to: 100, total: 200, plus: true, next: 100 } };
    const text = `${truncHeader(null)}\n${entriesText(100, 'app/x.rb')}\n_Showing 1-100 of 200+ lines. Use offset:100 for next page._`;
    assert.equal(scoreArm(tr01, rec(tr01, text), exp).status, 'pass');
    assert.ok(scoreArm(tr01, rec(tr01, text.replace('offset:100', 'offset:99')), exp).reasons.includes('hint'));
  });

  test('window: offset and limit windows are compared to the oracle slice', () => {
    const exp = { kind: 'window', label: 'app', header: { total: 200, plus: true, scanned: 200, shown: 50 },
      entries: Array.from({ length: 50 }, (_, i) => ({ path: `app/f${100 + i}.rb`, line: 101 + i })),
      hint: { from: 101, to: 150, total: 200, plus: true, next: 150 } };
    const body = Array.from({ length: 50 }, (_, i) => `app/f${100 + i}.rb:${101 + i}: x`).join('\n');
    const text = `${truncHeader('app').replace('showing 100', 'showing 50')}\n${body}\n_Showing 101-150 of 200+ lines. Use offset:150 for next page._`;
    assert.equal(scoreArm(tr03, rec(tr03, text), exp).status, 'pass');
  });

  test('discovery state: a capped header is never reported as complete', () => {
    const capped = '**200+ matches - first 200 lines scanned** in engines, showing 1\nengines/s0_engine/x.rb:3: a';
    const out = scoreArm(sc01, rec(sc01, capped), posExp);
    assert.equal(out.status, 'fail');
    assert.ok(out.reasons.includes('discovery_state'));
    assert.equal(out.discovery_state, 'truncated_incomplete');
  });

  test('discovery state classes: complete, truncated, refused, none', () => {
    assert.equal(discoveryStateOf(parseScopeText("No results found for 'a' in app.")), 'complete_in_scope');
    assert.equal(discoveryStateOf(parseScopeText('**1 match**, showing 1\nx.rb:1: a')), 'complete_in_scope');
    assert.equal(discoveryStateOf(parseScopeText('Path not allowed: ../etc')), 'refused');
    assert.equal(discoveryStateOf(parseScopeText('')), 'none');
  });

  test('static banner is inconclusive, never a pass', () => {
    const out = scoreArm(sc01, rec(sc01, '_[STATIC] App boot failed_\n**1 match**, showing 1\nengines/s0_engine/x.rb:3: a'), posExp);
    assert.deepEqual([out.status, out.reasons], ['inconclusive', ['static_banner']]);
  });

  test('determinism: byte-identical baseline passes; a differing response fails', () => {
    const base = { arm: tr01, record: rec(tr01, 'A') };
    assert.equal(scoreDeterminism(dt01, rec(dt01, 'A'), base).status, 'pass');
    assert.deepEqual(scoreDeterminism(dt01, rec(dt01, 'B'), base).reasons, ['raw_response_differs']);
    assert.equal(scoreDeterminism(dt01, undefined, base).status, 'inconclusive');
  });
});

describe('gate', () => {
  const pass = { id: 'a', status: 'pass', reasons: [] };
  const fail = { id: 'b', status: 'fail', reasons: ['entries'] };
  const inc = { id: 'c', status: 'inconclusive', reasons: ['unparsed_lines'] };
  test('GO only when every arm passes', () => assert.equal(gate([pass, pass]).result, 'GO'));
  test('NO_GO when valid evidence violates a contract', () => assert.equal(gate([pass, fail]).result, 'NO_GO'));
  test('inconclusive evidence dominates a failure', () => {
    const out = gate([fail, inc]);
    assert.deepEqual([out.result, out.stop, out.stop_arm], ['INCONCLUSIVE', 'unparsed_lines', 'c']);
  });
});

describe('oracle arithmetic', () => {
  test('budget follows the tool: all rows up to 10, half up to 100, then 100', () => {
    assert.deepEqual([0, 5, 11, 100, 101, 200].map(budgetFor), [0, 5, 6, 50, 100, 100]);
  });
  test('hidden and test paths are excluded only as declared', () => {
    assert.equal(isExcluded('.agents/skills/x.rb', false), true);
    assert.equal(isExcluded('app/x/doc/y.rb', false), true);
    assert.equal(isExcluded('spec/x.rb', false), false);
    assert.equal(isExcluded('spec/x.rb', true), true);
    assert.equal(isExcluded('app/services/x.rb', true), false);
  });
  test('plan arms keep the frozen argument set', () => {
    const plan = JSON.parse(readFileSync(join(HERE, 'plan.json'), 'utf8'));
    assert.equal(plan.length, 19);
    for (const arm of plan) {
      assert.equal(arm.args.exclude_tests, true, arm.id);
      assert.equal(arm.args.group_by_file, false, arm.id);
      assert.equal(arm.args.context_lines, 0, arm.id);
    }
  });
});

describe('fixture-backed oracle', { skip: haveFixture ? false : `fixture not found at ${FIXTURE}` }, () => {
  test('fixture satisfies every assumption', () => {
    assert.deepEqual(assertFixtureAssumptions(FIXTURE), []);
    assert.equal(execFileSync('git', ['-C', FIXTURE, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), REVISION);
  });
  test('planted tokens resolve to exactly the planted file lines', () => {
    assert.deepEqual(rowsFor(FIXTURE, 'EngineThing', undefined, true), [{ path: 'engines/s0_engine/app/services/s0_engine/engine_thing.rb', line: 3 }]);
    assert.deepEqual(rowsFor(FIXTURE, 'extended_value', 'lib', true), [{ path: 'lib/tasks/s0_reopened_thing_extension.rb', line: 5 }]);
    assert.deepEqual(rowsFor(FIXTURE, 'EngineThing', 'app', true), []);
  });
  test('truncated arms are truncated and their rows are the first of the path-sorted matches', () => {
    const tr = expectedFor(planArm('TR-01'), FIXTURE);
    assert.equal(tr.oracle_matches > CAP, true);
    assert.equal(tr.entries.length, 100);
    const all = rowsFor(FIXTURE, 'def', undefined, true);
    assert.deepEqual(tr.entries, all.slice(0, 100).map(({ path, line }) => ({ path, line })));
    assert.equal(tr.hint.next, 100);
  });
  test('ripgrep with the tool flags never returns a hidden path (local check, same binary)', { skip: (() => { try { execFileSync('rg', ['--version']); return false; } catch { return 'rg not on PATH'; } })() }, () => {
    const out = execFileSync('rg', ['--no-config', '--no-heading', '--with-filename', '--line-number', '--sort=path', '--path-separator', '/',
      '--crlf', '--max-count', '5', '-e', 'def', '--type-add', 'custom:*.rb', '--type', 'custom', '.'], { cwd: FIXTURE, encoding: 'utf8' });
    const hidden = out.split('\n').filter(Boolean).filter((l) => l.split(':')[0].split('/').some((s) => s.startsWith('.') && s !== '.'));
    assert.deepEqual(hidden, []);
  });
  test('the full ground truth builds from the plan', () => {
    const plan = JSON.parse(readFileSync(join(HERE, 'plan.json'), 'utf8'));
    const truth = buildGroundTruth(plan, FIXTURE);
    assert.equal(truth.arms.length, plan.length);
    const scored = scoreRun({ plan, records: {}, truth });
    assert.equal(scored.result, 'INCONCLUSIVE');
    assert.equal(scored.stop, 'missing');
  });
});
