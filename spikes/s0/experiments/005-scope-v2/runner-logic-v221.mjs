// E-SCOPE v2.2.1 corrective rules. Pure: no I/O, no upstream calls.
// Corrective only. v2.2 modules stay frozen and unedited. These rules fail closed where v2.2 did not:
//   - an unavailable, malformed, error, or timed-out tier probe is never served;
//   - a timeout on the tier probe is recorded as probe_timeout, with zero search calls;
//   - a GO requires calls_made === calls_planned and a consistent status, raw record set and scorer input.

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

// Consistency of the runner status, the raw record set and the scorer input. Any problem means the run is not scored as complete.
export function consistencyProblems({ plan, runStatus, recordNames }) {
  const problems = [];
  if (runStatus.calls_planned !== plan.length) problems.push(`calls_planned ${runStatus.calls_planned} differs from the plan (${plan.length})`);
  if (runStatus.calls_made !== recordNames.length) problems.push(`calls_made ${runStatus.calls_made} differs from the raw records (${recordNames.length})`);
  const expected = plan.slice(0, recordNames.length).map((step) => step.id ?? step.name);
  if (JSON.stringify(expected) !== JSON.stringify(recordNames)) problems.push('raw records are not the first planned calls, in order');
  if (runStatus.stop === null && runStatus.calls_made !== plan.length) problems.push('partial run with no runner stop');
  if (runStatus.stop_arm && recordNames.at(-1) !== runStatus.stop_arm) problems.push('stop_arm is not the last recorded call');
  return problems;
}
