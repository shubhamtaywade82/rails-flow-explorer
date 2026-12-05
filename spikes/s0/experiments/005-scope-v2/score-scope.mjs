// E-SCOPE v2 scorer (protocol section 7). Pure: consumes the plan, per-call records and oracle ground truth. No I/O.
// Verdicts per arm: pass | fail (valid evidence, contract violated) | inconclusive (evidence incomplete or invalid).
import { createHash } from 'node:crypto';
import { callOf, parseScopeText, sameArgs, shapeErrorOf } from './lib-scope.mjs';

const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const keyOf = (e) => `${e.path}:${e.line}`;
const sameEntries = (actual, expected) => actual.length === expected.length
  && actual.every((e, i) => e.path === expected[i].path && e.line === expected[i].line);
const hasDuplicates = (entries) => new Set(entries.map(keyOf)).size !== entries.length;
const sameHint = (a, b) => a.from === b.from && a.to === b.to && a.total === b.total && a.plus === b.plus && a.next === b.next;

const result = (arm, status, reasons, extra = {}) => ({ id: arm.id, kind: arm.kind, gt: arm.gt, status, reasons, ...extra });

// positive: one header with the expected count and label, exact rows, no hint.
// negative: exactly one empty-result line with the requested pattern and the expected label, no rows.
function contentReasons(arm, exp, call, p) {
  const reasons = [];
  if (call.isError) reasons.push('tool_error');
  if (hasDuplicates(p.entries)) reasons.push('duplicate_rows');
  if (exp.kind === 'negative') {
    if (!p.empties.length) return [...reasons, 'no_empty_line'];
    const [e] = p.empties;
    if (e.pattern !== arm.args.pattern) reasons.push('empty_pattern');
    if (e.label !== exp.label) reasons.push('empty_label');
    if (p.entries.length) reasons.push('entries_present');
    return reasons;
  }
  if (!p.counts.length) return [...reasons, 'no_count_header'];
  const [c] = p.counts;
  if (c.label !== exp.label) reasons.push('header_label');
  if (c.plus || c.scanned !== null || c.total !== exp.entries.length || c.shown !== exp.entries.length) reasons.push('header_count');
  if (p.hints.length) reasons.push('unexpected_hint');
  if (!sameEntries(p.entries, exp.entries)) reasons.push('entries');
  return reasons;
}

// truncated and window: capped header, label, shown count, exact rows and the pagination hint.
function truncatedReasons(_arm, exp, call, p) {
  const reasons = [];
  if (call.isError) reasons.push('tool_error');
  if (hasDuplicates(p.entries)) reasons.push('duplicate_rows');
  if (!p.counts.length) return [...reasons, 'no_count_header'];
  const [c] = p.counts;
  if (!c.plus || c.total !== exp.header.total || c.scanned !== exp.header.scanned) reasons.push('truncation_header');
  if (c.label !== exp.label) reasons.push('header_label');
  if (c.shown !== exp.header.shown) reasons.push('header_shown');
  if (!sameEntries(p.entries, exp.entries)) reasons.push('entries');
  const [h] = p.hints;
  const hintOk = exp.hint === null ? p.hints.length === 0 : Boolean(h) && sameHint(h, exp.hint);
  if (!hintOk) reasons.push('hint');
  return reasons;
}

function refusalNotFoundReasons(_arm, exp, call, p) {
  const reasons = [];
  if (call.isError) reasons.push('unexpected_error_flag');
  if (!p.notFound.length) return [...reasons, 'no_refusal_line'];
  const [r] = p.notFound;
  if (r.path !== exp.path) reasons.push('refusal_path');
  if (!r.listing.includes('app')) reasons.push('refusal_listing');
  return reasons;
}

function refusalNotAllowedReasons(_arm, exp, call, p) {
  const reasons = [];
  if (!call.isError) reasons.push('expected_error_flag');
  if (!p.notAllowed.length) return [...reasons, 'no_refusal_line'];
  const [r] = p.notAllowed;
  if (r.path !== exp.path) reasons.push('refusal_path');
  return reasons;
}

const JUDGES = {
  positive: contentReasons,
  negative: contentReasons,
  truncated: truncatedReasons,
  window: truncatedReasons,
  refusal_not_found: refusalNotFoundReasons,
  refusal_not_allowed: refusalNotAllowedReasons,
};

// Protocol 7.1: the discovery state the response discloses must equal the state the oracle requires.
const EXPECTED_STATE = {
  positive: 'complete_in_scope',
  negative: 'complete_in_scope',
  truncated: 'truncated_incomplete',
  window: 'truncated_incomplete',
  refusal_not_found: 'refused',
  refusal_not_allowed: 'refused',
};

export function discoveryStateOf(p) {
  if (p.notFound.length || p.notAllowed.length) return 'refused';
  if (p.counts.length && p.counts[0].plus) return 'truncated_incomplete';
  if (p.counts.length || p.empties.length) return 'complete_in_scope';
  return 'none';
}

export function scoreArm(arm, record, exp) {
  const call = callOf(record, arm.args);
  if (call.status !== 'ok') return result(arm, 'inconclusive', [call.status]);
  const p = parseScopeText(call.text);
  const raw_sha256 = sha256(call.text);
  if (p.staticBanner) return result(arm, 'inconclusive', ['static_banner'], { raw_sha256 });
  const shape = shapeErrorOf(p);
  if (shape) return result(arm, 'inconclusive', [shape], { raw_sha256 });
  const discovery_state = discoveryStateOf(p);
  const reasons = [...JUDGES[arm.kind](arm, exp, call, p)];
  if (discovery_state !== EXPECTED_STATE[arm.kind]) reasons.push('discovery_state');
  return result(arm, reasons.length ? 'fail' : 'pass', reasons, { discovery_state, raw_sha256 });
}

// Determinism: the repeated call must reproduce the baseline raw response byte for byte.
export function scoreDeterminism(arm, record, base) {
  const a = callOf(record, arm.args);
  const b = callOf(base.record, base.arm.args);
  if (a.status !== 'ok') return result(arm, 'inconclusive', [a.status]);
  if (b.status !== 'ok') return result(arm, 'inconclusive', [`baseline_${b.status}`]);
  if (!sameArgs(arm.args, base.arm.args)) return result(arm, 'inconclusive', ['baseline_args_differ']);
  const same = sha256(a.text) === sha256(b.text);
  return result(arm, same ? 'pass' : 'fail', same ? [] : ['raw_response_differs'], { raw_sha256: sha256(a.text) });
}

// Inconclusive evidence dominates: a fail is reported only when every arm produced complete, valid evidence.
export function gate(results) {
  const inc = results.find((r) => r.status === 'inconclusive');
  if (inc) return { result: 'INCONCLUSIVE', stop: inc.reasons[0] ?? 'inconclusive', stop_arm: inc.id };
  if (results.some((r) => r.status === 'fail')) return { result: 'NO_GO', stop: null, stop_arm: null };
  return { result: 'GO', stop: null, stop_arm: null };
}

export function summaryByGt(results) {
  const out = {};
  for (const r of results) {
    out[r.gt] ??= { arms: 0, pass: 0, fail: 0, inconclusive: 0 };
    out[r.gt].arms += 1;
    out[r.gt][r.status === 'inconclusive' ? 'inconclusive' : r.status] += 1;
  }
  return out;
}

// plan: array of arms; records: { [arm id]: parsed record file or undefined }; truth: output of oracle-scope.mjs.
export function scoreRun({ plan, records, truth }) {
  const armById = new Map(plan.map((a) => [a.id, a]));
  const expById = new Map(truth.arms.map((e) => [e.id, e]));
  const results = plan.map((arm) => (arm.kind === 'determinism'
    ? scoreDeterminism(arm, records[arm.id], { arm: armById.get(arm.baseline), record: records[arm.baseline] })
    : scoreArm(arm, records[arm.id], expById.get(arm.id))));
  return { ...gate(results), by_gt: summaryByGt(results), arms: results };
}
