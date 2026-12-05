// E-SCOPE v2.2.1 scorer. Pure: no I/O, no upstream calls.
// The arm judgement and the runner-stop precedence come unchanged from the frozen v2.2 scorer (score-scope-v22.mjs).
// v2.2.1 adds one rule: the record list must match the plan position by position (name, seq and arguments), the status must
// agree with it, and a GO needs every planned call present. Any failure is INCONCLUSIVE, never GO.
import { scoreRunV22 } from './score-scope-v22.mjs';
import { consistencyProblems } from './runner-logic-v221.mjs';

// recordList: [{ seq, name, arguments, record }] in seq order, one entry per raw record file.
export function scoreRunV221({ plan, recordList, truth, runStatus }) {
  const consistency_problems = consistencyProblems({
    plan,
    runStatus,
    recordList: recordList.map(({ seq, name, arguments: args }) => ({ seq, name, arguments: args })),
  });
  const records = Object.fromEntries(recordList.map((entry) => [entry.name, entry.record]));
  const scored = scoreRunV22({ plan, records, truth, runner: { stop: runStatus.stop, stop_arm: runStatus.stop_arm } });
  if (consistency_problems.length > 0) {
    return { ...scored, result: 'INCONCLUSIVE', stop: 'consistency_failed', stop_arm: null, consistency_problems };
  }
  if (scored.result === 'GO' && runStatus.calls_made !== plan.length) {
    return { ...scored, result: 'INCONCLUSIVE', stop: 'partial_run', stop_arm: null, consistency_problems };
  }
  return { ...scored, consistency_problems };
}
