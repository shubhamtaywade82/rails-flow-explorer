// Tests for the E-LEX logic (protocol v1.2). Run: node --test spikes/s0/experiments/004-lexical/test-lexical.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  REVISION, TARGETS, caselessPattern, candidateList, distinctTokens, fixturePasses, gate, inScope,
  isTruncated, normalizeTerm, parseResponse, provenance, roundRobin,
} from './lib-lexical.mjs';
import { attemptsFor } from './score-lexical.mjs';
import { classify, decide, scoreQuery, scoreStep, scoreTargets } from './score-core.mjs';

const hit = (path, line = 1, kind = 'content') => ({ path, line, kind });
const QUERIES = ['Q-INVOICE', 'Q-NOTIFICATION', 'Q-EXPORT', 'Q-REFUND', 'Q-ACCESS'];
const STEP = {
  seq: '001', name: 'Q-X-a', query: 'Q-X', token: 'a', tool: 'rails_search_code',
  arguments: { pattern: '[aA]', limit: 2000 },
};
const envelope = (text) => ({ result: { content: [{ type: 'text', text }] } });
const okRecord = (text) => ({ name: STEP.name, tool: STEP.tool, arguments: STEP.arguments, error: null, response: envelope(text) });
const RESPONSE = ['# Search: `a`', '**2 matches**, showing 2', '```', 'app/a.rb:3: class A', 'app/b.rb:9: x', '```'].join('\n');
const FOOTER = '_Something wrong, missing or failing in rails-ai-context itself, or an improvement? Ask the user whether to file it at https://github.com/crisnahine/rails-ai-context/issues_';

// Observed in experiment 005 (the v1.1 stop), verbatim. Each names its own requested pattern.
const OBSERVED_EMPTY = [
  { token: 'generation', text: "No results found for '[gG][eE][nN][eE][rR][aA][tT][iI][oO][nN]' in app." },
  { token: 'customer', text: "No results found for '[cC][uU][sS][tT][oO][mM][eE][rR]' in app." },
  { token: 'reversal', text: "No results found for '[rR][eE][vV][eE][rR][sS][aA][lL]' in app." },
];

const withTempDir = (fn) => {
  const root = mkdtempSync(join(tmpdir(), 'elex-test-'));
  try {
    fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

test('normalization lowercases, collapses punctuation and removes duplicates per query', () => {
  assert.equal(normalizeTerm('CSV-Export  report!'), 'csv export report');
  assert.deepEqual(
    distinctTokens(['generate invoice', 'invoice generation', 'billing invoice']),
    ['generate', 'invoice', 'generation', 'billing'],
  );
});

test('caseless pattern is a per-letter character class and leaves digits literal', () => {
  assert.equal(caselessPattern('csv'), '[cC][sS][vV]');
  assert.equal(caselessPattern('v2'), '[vV]2');
});

test('every frozen target is an in-scope file', () => {
  assert.ok(TARGETS.every((t) => inScope(t.file)));
});

test('observed empty-result lines parse as empty lists when the quoted pattern equals the requested pattern', () => {
  for (const { token, text } of OBSERVED_EMPTY) {
    const parsed = parseResponse(text, caselessPattern(token));
    assert.equal(parsed.empties, 1, token);
    assert.equal(parsed.unparsed, 0, token);
    assert.equal(parsed.shapeError, null, token);
    assert.deepEqual(parsed.hits, [], token);
  }
});

test('an empty-result line naming a different pattern is unrecognised: fail closed', () => {
  const parsed = parseResponse(OBSERVED_EMPTY[0].text, caselessPattern('customer'));
  assert.equal(parsed.empties, 0);
  assert.equal(parsed.unparsed, 1);
});

test('an empty-result line for another scope than app is unrecognised', () => {
  const parsed = parseResponse("No results found for '[aA]' in lib.", '[aA]');
  assert.equal(parsed.empties, 0);
  assert.equal(parsed.unparsed, 1);
});

test('an empty-result line alongside entries is malformed', () => {
  const parsed = parseResponse(`app/a.rb:3: class A\n${OBSERVED_EMPTY[1].text}`, caselessPattern('customer'));
  assert.equal(parsed.shapeError, 'empty_with_entries');
});

test('two empty-result lines in one response are malformed', () => {
  const parsed = parseResponse(`${OBSERVED_EMPTY[1].text}\n${OBSERVED_EMPTY[1].text}`, caselessPattern('customer'));
  assert.equal(parsed.shapeError, 'multiple_empty_lines');
});

test('an empty-result line with an unexpected footer is unrecognised: fail closed', () => {
  const parsed = parseResponse(`${OBSERVED_EMPTY[2].text}\n_Error: index unavailable_`, caselessPattern('reversal'));
  assert.equal(parsed.unparsed, 1);
});

test('the explicit 0-count header is an empty list; a 0-count header with entries is a count mismatch', () => {
  const empty = parseResponse('# Search: `zzz`\n**0 matches**, showing 0', '[zZ]');
  assert.equal(empty.shapeError, null);
  assert.deepEqual(empty.hits, []);
  assert.equal(parseResponse('**0 matches**, showing 0\napp/a.rb:3: x', '[aA]').shapeError, 'count_mismatch');
});

test('parser accepts the observed grammar and fails closed on an unknown footer', () => {
  const parsed = parseResponse(`${RESPONSE}\n${FOOTER}`, '[aA]');
  assert.deepEqual(parsed.hits.map((h) => [h.path, h.line]), [['app/a.rb', 3], ['app/b.rb', 9]]);
  assert.equal(parsed.shapeError, null);
  assert.equal(parsed.unparsed, 0);
  assert.equal(parseResponse(`${RESPONSE}\n_Error: tool failed_`, '[aA]').unparsed, 1);
});

test('shape: the count line must be present, unique and equal to the number of entries', () => {
  assert.equal(parseResponse('app/a.rb:3: x', '[aA]').shapeError, 'no_count_line');
  assert.equal(parseResponse('**2 matches**, showing 2\napp/a.rb:3: x', '[aA]').shapeError, 'count_mismatch');
  assert.equal(parseResponse('**1 match**, showing 1\n**1 match**, showing 1\napp/a.rb:3: x', '[aA]').shapeError, 'multiple_count_lines');
});

test('duplicate entries count toward the header but collapse to one candidate', () => {
  const text = ['**3 matches**, showing 3', 'app/a.rb:3: x', 'app/a.rb:9: y', 'app/b.rb:1: z'].join('\n');
  const parsed = parseResponse(text, '[aA]');
  assert.equal(parsed.shapeError, null);
  const { list } = candidateList(parsed.hits);
  assert.deepEqual(list.map((h) => h.path), ['app/a.rb', 'app/b.rb']);
  assert.equal(roundRobin([{ token: 'a', list }]).length, 2);
});

test('the static banner is detected and is not itself an unparsed line', () => {
  const parsed = parseResponse('_[STATIC] App boot failed (Bundler::GemNotFound: Could not find 3 gems)_', '[aA]');
  assert.equal(parsed.staticBanner, true);
  assert.equal(parsed.unparsed, 0);
});

test('path-only requires a whole line; a path inside other text is unparsed', () => {
  assert.deepEqual(parseResponse('lib/tools/thing.rb', '[aA]').hits, [{ path: 'lib/tools/thing.rb', line: null, kind: 'path_only' }]);
  assert.equal(parseResponse('see app/x.rb here', '[aA]').unparsed, 1);
});

test('truncation is flagged only when the header reports fewer shown than total', () => {
  assert.equal(isTruncated({ total: 40, shown: 30 }), true);
  assert.equal(isTruncated({ total: 30, shown: 30 }), false);
  assert.equal(isTruncated(null), false);
});

test('scope excludes tests, excluded prefixes and paths outside app/ and lib/', () => {
  const { list, excluded } = candidateList([
    hit('app/x.rb'), hit('test/x_test.rb'), hit('app/y_spec.rb'), hit('docs/z.rb'),
    hit('engines/e/app/x.rb'), hit('lib/ok.rb'),
  ]);
  assert.deepEqual(list.map((h) => h.path), ['app/x.rb', 'lib/ok.rb']);
  assert.equal(excluded, 4);
});

test('candidate identity is the path; first occurrence keeps order, a content line beats a path-only line', () => {
  const { list } = candidateList([
    hit('app/a.rb', null, 'path_only'), hit('app/b.rb', 4), hit('app/a.rb', 12), hit('app/b.rb', 9),
  ]);
  assert.deepEqual(list.map((h) => [h.path, h.line]), [['app/a.rb', 12], ['app/b.rb', 4]]);
});

test('round-robin: earlier token wins a tie, duplicates are skipped, provenance keeps every retrieval', () => {
  const lists = [
    { token: 'a', list: [hit('app/a.rb'), hit('app/b.rb'), hit('app/c.rb')] },
    { token: 'b', list: [hit('app/b.rb'), hit('app/d.rb'), hit('app/a.rb')] },
  ];
  const selected = roundRobin(lists);
  assert.deepEqual(selected.map((s) => [s.position, s.path, s.selected_by, s.token_rank]), [
    [1, 'app/a.rb', 'a', 0],
    [2, 'app/b.rb', 'b', 0],
    [3, 'app/d.rb', 'b', 1],
    [4, 'app/c.rb', 'a', 2],
  ]);
  const retrievals = provenance(lists).get('app/a.rb');
  assert.deepEqual(retrievals.map((r) => [r.token, r.token_rank]), [['a', 0], ['b', 2]]);
});

test('selection is capped at the top-30 denominator', () => {
  const long = Array.from({ length: 40 }, (_, i) => hit(`app/f${i}.rb`));
  assert.equal(roundRobin([{ token: 'a', list: long }]).length, 30);
});

test('gate labels: 9 of 10 is GO, 8 of 10 is NO_GO, any non-evaluable target is INCONCLUSIVE', () => {
  assert.equal(gate({ found: 9, evaluable: 10 }), 'GO');
  assert.equal(gate({ found: 8, evaluable: 10 }), 'NO_GO');
  assert.equal(gate({ found: 10, evaluable: 9 }), 'INCONCLUSIVE');
});

test('fixture gate requires the frozen head, a clean tree and no unexpected ignored artifacts', () => {
  const good = {
    head: REVISION, origin: 'https://github.com/shubhamtaywade82/expense_pro', tracked_changes: 0,
    untracked: 0, ignored_unexpected: [],
  };
  assert.equal(fixturePasses(good), true);
  assert.equal(fixturePasses({ ...good, head: 'deadbeef' }), false);
  assert.equal(fixturePasses({ ...good, tracked_changes: 1 }), false);
  assert.equal(fixturePasses({ ...good, ignored_unexpected: ['public/unknown.bin'] }), false);
});

test('classify: missing, mismatched arguments, JSON-RPC error, isError, transport error and ok', () => {
  assert.equal(classify(STEP, null).status, 'missing');
  assert.equal(classify(STEP, { ...okRecord(RESPONSE), arguments: { pattern: 'x' } }).status, 'arguments_mismatch');
  assert.equal(classify(STEP, { ...okRecord(RESPONSE), response: { error: { message: 'bad' } } }).status, 'failed');
  assert.equal(classify(STEP, { ...okRecord(RESPONSE), response: { result: { isError: true, content: [] } } }).status, 'failed');
  assert.equal(classify(STEP, { ...okRecord(RESPONSE), error: 'socket closed' }).status, 'failed');
  assert.equal(classify(STEP, okRecord(RESPONSE)).text, RESPONSE);
});

test('retry: a failed first attempt followed by an ok retry scores the retry; no ok attempt is an error row', () => {
  const retried = scoreStep(STEP, [{ attempt: 1, status: 'failed', failure: 'socket' }, { attempt: 2, status: 'ok', text: RESPONSE }]);
  assert.equal(retried.status, 'ok');
  assert.equal(retried.attempts.length, 2);
  assert.deepEqual(retried.list.map((h) => h.path), ['app/a.rb', 'app/b.rb']);
  assert.equal(scoreStep(STEP, [{ attempt: 1, status: 'failed' }, { attempt: 2, status: 'failed' }]).status, 'error');
});

test('an observed empty result scores as an ok, empty, well-formed row', () => {
  const step = { ...STEP, token: 'customer', arguments: { ...STEP.arguments, pattern: caselessPattern('customer') } };
  const row = scoreStep(step, [{ attempt: 1, status: 'ok', text: OBSERVED_EMPTY[1].text }]);
  assert.equal(row.status, 'ok');
  assert.equal(row.empty_result, true);
  assert.equal(row.shape_error, null);
  assert.equal(row.unparsed_lines, 0);
  assert.deepEqual(row.list, []);
});

test('missing records: no file in any run directory is missing, and the step becomes an error row', () => {
  withTempDir((root) => {
    const run = join(root, 'run1');
    mkdirSync(run);
    const attempts = attemptsFor(STEP, [run]);
    assert.deepEqual(attempts.map((a) => a.status), ['missing']);
    assert.equal(scoreStep(STEP, attempts).status, 'error');
  });
});

test('attemptsFor matches records by name across run directories, not by sequence', () => {
  withTempDir((root) => {
    const run1 = join(root, 'run1');
    const run2 = join(root, 'run2');
    mkdirSync(run1);
    mkdirSync(run2);
    writeFileSync(join(run1, '007-Q-X-a.json'), JSON.stringify({ ...okRecord(RESPONSE), error: 'socket' }));
    writeFileSync(join(run2, '001-Q-X-a.json'), JSON.stringify(okRecord(RESPONSE)));
    assert.deepEqual(attemptsFor(STEP, [run1, run2]).map((a) => a.status), ['failed', 'ok']);
  });
});

test('two records with the same name in one run directory are duplicate_records, not a choice', () => {
  withTempDir((root) => {
    writeFileSync(join(root, '001-Q-X-a.json'), JSON.stringify(okRecord(RESPONSE)));
    writeFileSync(join(root, '002-Q-X-a.json'), JSON.stringify(okRecord(RESPONSE)));
    assert.deepEqual(attemptsFor(STEP, [root]).map((a) => a.status), ['duplicate_records']);
  });
});

const allQueries = (overrides = {}) => new Map(QUERIES.map((q) => [
  q,
  scoreQuery(q, overrides[q] ?? [{ token: 'x', status: 'ok', list: [], truncated: false }]),
]));

test('an incomplete query makes its targets not evaluable, never found', () => {
  const queries = allQueries({ 'Q-INVOICE': [{ token: 'invoice', status: 'error', list: [], truncated: false }] });
  const invoice = scoreTargets(queries).filter((t) => t.query === 'Q-INVOICE');
  assert.equal(invoice.length, 2);
  assert.ok(invoice.every((t) => t.evaluable === false && t.found === null && t.outcome === 'not_evaluable'));
});

test('a found target keeps its position and every retrieval, including retrievals outside the top 30', () => {
  const queries = allQueries({ 'Q-INVOICE': [
    { token: 'generate', status: 'ok', list: [hit('app/x.rb')], truncated: false },
    { token: 'invoice', status: 'ok', list: [hit('app/services/invoice_generator.rb', 4)], truncated: false },
    { token: 'billing', status: 'ok', list: [hit('app/y.rb'), hit('app/services/invoice_generator.rb', 2)], truncated: false },
  ] });
  const target = scoreTargets(queries).find((t) => t.id === 'GT-LX-02');
  assert.equal(target.found, true);
  assert.equal(target.selected_position, 2);
  assert.equal(target.selected_by, 'invoice');
  assert.deepEqual(target.retrievals.map((r) => [r.token, r.token_rank]), [['invoice', 0], ['billing', 1]]);
});

test('a token whose result is empty leaves the other tokens of its query unaffected', () => {
  const queries = allQueries({ 'Q-INVOICE': [
    { token: 'generate', status: 'ok', list: [hit('app/services/invoice_generator.rb', 4)], truncated: false },
    { token: 'generation', status: 'ok', list: [], truncated: false },
  ] });
  const q = queries.get('Q-INVOICE');
  assert.equal(q.status, 'complete');
  assert.equal(q.selected.length, 1);
  assert.equal(scoreTargets(queries).find((t) => t.id === 'GT-LX-02').found, true);
});

const targetsFound = (n) => TARGETS.map((t, i) => ({ id: t.id, evaluable: true, found: i < n }));
const OK_ROW = { status: 'ok', static_banner: false, unparsed_lines: 0, shape_error: null };
const CLEAN = { rows: [OK_ROW], manifestOk: true, preflightOk: true, postOk: true };

test('gate outcome: 9 of 10 is GO and 8 of 10 is NO_GO when no stop applies', () => {
  assert.equal(decide({ ...CLEAN, targets: targetsFound(9) }).result, 'GO');
  assert.equal(decide({ ...CLEAN, targets: targetsFound(8) }).result, 'NO_GO');
});

test('every stop reason yields INCONCLUSIVE and names the reason', () => {
  const cases = [
    [{ manifestOk: false }, 'manifest_mismatch'],
    [{ preflightOk: false }, 'preflight_failed'],
    [{ rows: [{ ...OK_ROW, status: 'error' }] }, 'retry_exhausted'],
    [{ rows: [{ ...OK_ROW, static_banner: true }] }, 'served_mode_violation'],
    [{ rows: [{ ...OK_ROW, unparsed_lines: 1 }] }, 'unparsed_lines'],
    [{ rows: [{ ...OK_ROW, shape_error: 'no_count_line' }] }, 'no_count_line'],
    [{ postOk: false }, 'post_run_fixture_changed'],
  ];
  for (const [override, reason] of cases) {
    const d = decide({ ...CLEAN, targets: targetsFound(10), ...override });
    assert.equal(d.stop, reason);
    assert.equal(d.result, 'INCONCLUSIVE');
  }
});

test('a missing record cannot become NO_GO: its query is not evaluable and the run is INCONCLUSIVE', () => {
  withTempDir((root) => {
    const rows = [scoreStep(STEP, attemptsFor(STEP, [root]))];
    const queries = allQueries({ 'Q-EXPORT': [{ token: 'export', status: 'error', list: [], truncated: false }] });
    const d = decide({ rows, targets: scoreTargets(queries), manifestOk: true, preflightOk: true, postOk: true });
    assert.equal(d.result, 'INCONCLUSIVE');
    assert.equal(d.stop, 'retry_exhausted');
    assert.equal(d.evaluable, 8);
  });
});
