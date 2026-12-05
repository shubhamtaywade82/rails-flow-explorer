#!/usr/bin/env node
// E-SCOPE v2.2 I/O wrapper. Reads the raw records and the run status, scores them with score-scope-v22.mjs and writes
// structured evidence. The evidence holds paths, line numbers, counts, labels, discovery states and hashes. No response text.
// Usage: node run-score-scope-v22.mjs --plan plan.json --truth ground-truth-scope-v2.yml --raw <dir> --out <evidence.json>
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { callOf, parseScopeText } from './lib-scope.mjs';
import { scoreRunV22 } from './score-scope-v22.mjs';

const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const RECORD_FILE = /^\d{3}-(.+)\.json$/;

// Records are keyed by step name (the arm id). A duplicate name is a run error.
export function loadRecordsV22(dir) {
  const records = {};
  for (const file of readdirSync(dir).filter((f) => RECORD_FILE.test(f)).sort()) {
    const record = JSON.parse(readFileSync(resolve(dir, file), 'utf8'));
    if (records[record.name] !== undefined) throw new Error(`duplicate record for ${record.name}`);
    records[record.name] = record;
  }
  return records;
}

function observedOf(arm, record) {
  const call = callOf(record, arm.args);
  if (call.status !== 'ok') return { transport: call.status };
  const p = parseScopeText(call.text);
  return {
    is_error: call.isError,
    counts: p.counts,
    hints: p.hints,
    empties: p.empties,
    not_found: p.notFound,
    not_allowed: p.notAllowed,
    entries: p.entries,
    unparsed_lines: p.unparsed,
    path_only_lines: p.pathOnly,
    static_banner: p.staticBanner,
  };
}

export function buildEvidenceV22({ plan, truth, planText, truthText, probePlanText, records, runStatus, scored, rawDirName }) {
  const armById = new Map(plan.map((a) => [a.id, a]));
  const arms = scored.arms.map((r) => {
    const arm = armById.get(r.id);
    const record = records[r.id];
    return {
      id: r.id,
      kind: r.kind,
      gt: r.gt,
      status: r.status,
      reasons: r.reasons,
      discovery_state: r.discovery_state ?? null,
      raw_sha256: r.raw_sha256 ?? null,
      baseline_raw_sha256: r.baseline_raw_sha256 ?? null,
      duration_ms: record?.durationMs ?? null,
      observed: arm.kind === 'determinism' || !record ? null : observedOf(arm, record),
    };
  });
  const countReason = (name) => arms.filter((a) => a.reasons.includes(name)).length;
  return {
    experiment: '005-scope-v2',
    stage: 'E-SCOPE',
    protocol: 'v2.2',
    run: 2,
    fixture_commit_sha: truth.revision,
    plan_sha256: sha256(planText),
    probe_plan_sha256: sha256(probePlanText),
    truth_sha256: sha256(truthText),
    result: scored.result,
    stop: scored.stop,
    stop_arm: scored.stop_arm,
    runner: {
      calls_planned: runStatus.calls_planned,
      calls_made: runStatus.calls_made,
      stop: runStatus.stop,
      stop_arm: runStatus.stop_arm,
      stop_detail: runStatus.stop_detail,
      preflight: runStatus.preflight,
    },
    by_gt: scored.by_gt,
    invariants: {
      static_banner: countReason('static_banner'),
      unparsed_lines: countReason('unparsed_lines'),
      path_only_lines: countReason('path_only_lines'),
      duplicate_rows: countReason('duplicate_rows'),
      transport_errors: arms.filter((a) => ['missing', 'transport_error', 'arguments_mismatch'].some((s) => a.reasons.includes(s))).length,
      discovery_state_mismatch: countReason('discovery_state'),
      determinism_not_served: arms.filter((a) => a.reasons.some((x) => x === 'baseline_static' || x === 'repeat_static')).length,
    },
    raw_directory: `spikes/s0/captures/raw/${rawDirName} (git-ignored; response text stays there)`,
    arms,
  };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const opt = (name) => {
    const i = process.argv.indexOf(`--${name}`);
    if (i < 0) throw new Error(`missing --${name}`);
    return process.argv[i + 1];
  };
  const planText = readFileSync(opt('plan'), 'utf8');
  const truthText = readFileSync(opt('truth'), 'utf8');
  const probePlanText = readFileSync(opt('probe-plan'), 'utf8');
  const rawDir = resolve(opt('raw'));
  const plan = JSON.parse(planText);
  const truth = JSON.parse(truthText);
  const runStatus = JSON.parse(readFileSync(resolve(rawDir, 'run-status-v22.json'), 'utf8'));
  const records = loadRecordsV22(rawDir);
  const scored = scoreRunV22({ plan, records, truth, runner: { stop: runStatus.stop, stop_arm: runStatus.stop_arm } });
  const evidence = buildEvidenceV22({ plan, truth, planText, truthText, probePlanText, records, runStatus, scored, rawDirName: '007-scope-v2-run2' });
  writeFileSync(opt('out'), `${JSON.stringify(evidence, null, 2)}\n`);
  console.log(JSON.stringify({ result: scored.result, stop: scored.stop, stop_arm: scored.stop_arm, calls_made: runStatus.calls_made, by_gt: scored.by_gt, invariants: evidence.invariants }, null, 2));
}
