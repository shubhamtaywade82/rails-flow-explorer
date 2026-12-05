// E-SCOPE v2.2.1 scorer. Pure: no I/O, no upstream calls.
// The arm judgement and the runner-stop precedence come unchanged from the frozen v2.2 scorer (score-scope-v22.mjs).
// v2.2.1 adds one rule: an inconsistent run record is INCONCLUSIVE, and a GO needs calls_made === calls_planned.
import { scoreRunV22 } from './score-scope-v22.mjs';
import { consistencyProblems } from './runner-logic-v221.mjs';

export function scoreRunV221({ plan, records, truth, runStatus }) {
  const recordNames = Object.keys(records);
  const consistency_problems = consistencyProblems({ plan, runStatus, recordNames });
  const scored = scoreRunV22({ plan, records, truth, runner: { stop: runStatus.stop, stop_arm: runStatus.stop_arm } });
  if (consistency_problems.length > 0) {
    return { ...scored, result: 'INCONCLUSIVE', stop: 'consistency_failed', stop_arm: null, consistency_problems };
  }
  if (scored.result === 'GO' && runStatus.calls_made !== plan.length) {
    return { ...scored, result: 'INCONCLUSIVE', stop: 'partial_run', stop_arm: null, consistency_problems };
  }
  return { ...scored, consistency_problems };
}
