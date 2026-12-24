// E-SCOPE v2.2 scorer. Pure: no I/O, no upstream calls.
// Every arm except DT-01 is judged by the frozen v2.1 scorer (score-scope.mjs), unchanged.
// DT-01 is mode-aware (protocol v2.2 section 3.1). A runner stop (preflight or runtime mode) decides the run.
import { createHash } from 'node:crypto';
import { callOf, sameArgs } from './lib-scope.mjs';
import { scoreArm, summaryByGt, gate } from './score-scope.mjs';
import { tierOfText } from './runner-logic-v22.mjs';

const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const result = (arm, status, reasons, extra = {}) => ({ id: arm.id, kind: arm.kind, gt: arm.gt, status, reasons, ...extra });

// A determinism verdict needs two served responses from the same run, with identical arguments and identical bytes.
// Any static response makes the verdict inconclusive, never a pass.
export function scoreDeterminismV22(arm, record, base) {
  const repeat = callOf(record, arm.args);
  const baseline = callOf(base.record, base.arm.args);
  if (repeat.status !== 'ok') return result(arm, 'inconclusive', [`repeat_${repeat.status}`]);
  if (baseline.status !== 'ok') return result(arm, 'inconclusive', [`baseline_${baseline.status}`]);
  if (!sameArgs(arm.args, base.arm.args)) return result(arm, 'inconclusive', ['baseline_args_differ']);
  const reasons = [];
  if (tierOfText(baseline.text) === 'static') reasons.push('baseline_static');
  if (tierOfText(repeat.text) === 'static') reasons.push('repeat_static');
  if (reasons.length) return result(arm, 'inconclusive', reasons);
  const same = sha256(repeat.text) === sha256(baseline.text);
  return result(arm, same ? 'pass' : 'fail', same ? [] : ['raw_response_differs'], {
    raw_sha256: sha256(repeat.text),
    baseline_raw_sha256: sha256(baseline.text),
  });
}

// runner: { stop: null | 'preflight_failed' | 'runtime_mode_failure', stop_arm, detail } from the execution record.
export function scoreRunV22({ plan, records, truth, runner = { stop: null } }) {
  const armById = new Map(plan.map((a) => [a.id, a]));
  const expById = new Map(truth.arms.map((e) => [e.id, e]));
  const results = plan.map((arm) => (arm.kind === 'determinism'
    ? scoreDeterminismV22(arm, records[arm.id], { arm: armById.get(arm.baseline), record: records[arm.baseline] })
    : scoreArm(arm, records[arm.id], expById.get(arm.id))));
  if (runner.stop) {
    return {
      result: 'INCONCLUSIVE',
      stop: runner.stop,
      stop_arm: runner.stop_arm ?? null,
      by_gt: summaryByGt(results),
      arms: results,
    };
  }
  return { ...gate(results), by_gt: summaryByGt(results), arms: results };
}
