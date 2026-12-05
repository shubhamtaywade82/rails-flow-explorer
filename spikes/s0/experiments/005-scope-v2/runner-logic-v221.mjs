// E-SCOPE v2.2.1 corrective rules. Pure: no I/O, no upstream calls.
// Corrective only. v2.2 modules stay frozen and unedited. These rules fail closed where v2.2 did not:
//   - an unavailable, malformed, error, or timed-out tier probe is never served;
//   - a timeout on the tier probe is recorded as probe_timeout, with zero search calls;
//   - a GO requires that every planned call is present once, in order, with its planned arguments, and that the status agrees.
import { sameArgs } from './lib-scope.mjs';

const STATIC_MARKER = /\[UNAVAILABLE: static tier\]|\[STATIC\]/;
const SERVED_HEADING = '# Runtime Info';

export const textOfResponse = (response) => (response?.result?.content ?? []).map((c) => c.text ?? '').join('\n');

// Served only when all hold: a result exists; no static marker; isError is not true; the first line is the expected heading.
// A probe that timed out, returned an error, or returned anything else is unknown. Unknown is never served.
export function tierOfProbe(probe) {
  if (!probe || probe.timeout !== undefined || !probe.result || typeof probe.result !== 'object') return 'unknown';
  const text = textOfResponse(probe);
  if (STATIC_MARKER.test(text)) return 'static';
  if (probe.result.isError === true) return 'unknown';
  return text.split('\n')[0] === SERVED_HEADING ? 'served' : 'unknown';
}

// Decides whether any search call may be made. Every failure path returns searchCallsAllowed false.
export function planRun({ localPassed, bootPassed, probe }) {
  if (!localPassed) return { stop: 'preflight_failed', reason: 'local_checks', searchCallsAllowed: false };
  if (!bootPassed) return { stop: 'preflight_failed', reason: 'boot_checks', searchCallsAllowed: false };
  if (probe?.timeout !== undefined) return { stop: 'probe_timeout', reason: String(probe.timeout), searchCallsAllowed: false };
  const tier = tierOfProbe(probe);
  if (tier === 'static') return { stop: 'static_tier_detected', reason: 'tier probe returned the static-tier marker', searchCallsAllowed: false };
  if (tier !== 'served') return { stop: 'probe_unavailable', reason: 'tier probe is not a valid served-runtime result', searchCallsAllowed: false };
  return { stop: null, reason: null, searchCallsAllowed: true };
}

// A plan step is an arm (id, args) or a probe step (name, arguments). Both are accepted.
export const planName = (step) => step.id ?? step.name;
export const planArgs = (step) => step.args ?? step.arguments;

// Checks the record list against the plan, position by position. recordList is in seq order, one entry per raw record file:
// { seq, name, arguments }. A duplicated request, a missing request, a gap in seq, a wrong name or wrong arguments at any
// position, a partial run with no runner stop, and a status that disagrees with the record list are all problems.
export function consistencyProblems({ plan, runStatus, recordList }) {
  const problems = [];
  if (runStatus.calls_planned !== plan.length) problems.push(`calls_planned ${runStatus.calls_planned} differs from the plan (${plan.length})`);
  if (runStatus.calls_made !== recordList.length) problems.push(`calls_made ${runStatus.calls_made} differs from the raw records (${recordList.length})`);
  if (recordList.length > plan.length) problems.push(`${recordList.length} raw records for ${plan.length} planned calls`);
  recordList.forEach((record, index) => {
    const step = plan[index];
    const position = index + 1;
    if (!step) return;
    if (record.seq !== String(position).padStart(3, '0')) problems.push(`position ${position} has seq ${record.seq}`);
    if (record.name !== planName(step)) problems.push(`position ${position} is ${record.name}, planned ${planName(step)}`);
    else if (!sameArgs(record.arguments, planArgs(step))) problems.push(`position ${position} (${record.name}) arguments differ from the plan`);
  });
  if (runStatus.stop === null && recordList.length !== plan.length) problems.push('partial run with no runner stop');
  if (runStatus.stop_arm && recordList.at(-1)?.name !== runStatus.stop_arm) problems.push('stop_arm is not the last recorded call');
  return problems;
}
