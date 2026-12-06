// E-SCOPE v2 I/O wrapper. Reads probe records from a raw directory (git-ignored), scores them with score-scope.mjs and
// writes structured evidence. The evidence holds paths, line numbers, counts, labels and hashes. It holds no response text.
// Usage: node run-score-scope.mjs --plan plan.json --truth ground-truth-scope-v2.yml --probe-plan probe-plan.json
//          --raw <dir> --out <evidence.json>
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { callOf, parseScopeText } from './lib-scope.mjs';
import { scoreRun } from './score-scope.mjs';

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const RECORD_FILE = /^\d{3}-(.+)\.json$/;

// Probe records are keyed by the step name, which is the arm id. A duplicate name is a run error, not a choice.
export function loadRecords(dir) {
  const records = {};
  for (const file of readdirSync(dir).filter((f) => RECORD_FILE.test(f)).sort()) {
    const record = JSON.parse(readFileSync(resolve(dir, file), 'utf8'));
    if (records[record.name] !== undefined) throw new Error(`duplicate record for ${record.name}`);
    records[record.name] = record;
  }
  return records;
}

// Structured view of a response: the parser's counts and rows, never the text itself.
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

export function buildEvidence({ plan, truth: _truth, probePlanText, planText, truthText, records, scored, fixtureSha, env }) {
  const arms = scored.arms.map((r) => {
    const arm = plan.find((a) => a.id === r.id);
    const record = records[r.id];
    return {
      id: r.id,
      kind: r.kind,
      gt: r.gt,
      status: r.status,
      reasons: r.reasons,
      discovery_state: r.discovery_state ?? null,
      raw_sha256: r.raw_sha256 ?? null,
      duration_ms: record?.durationMs ?? null,
      observed: arm.kind === 'determinism' ? null : observedOf(arm, record),
    };
  });
  const countReason = (name) => arms.filter((a) => a.reasons.includes(name)).length;
  return {
    experiment: '005-scope-v2',
    stage: 'E-SCOPE',
    protocol: 'v2.1 (RUN)',
    fixture_commit_sha: fixtureSha,
    plan_sha256: sha256(planText),
    probe_plan_sha256: sha256(probePlanText),
    truth_sha256: sha256(truthText),
    gem: 'rails-ai-context 5.39.1',
    engine: env.engine,
    result: scored.result,
    stop: scored.stop,
    stop_arm: scored.stop_arm,
    by_gt: scored.by_gt,
    invariants: {
      static_banner: countReason('static_banner'),
      unparsed_lines: countReason('unparsed_lines'),
      path_only_lines: countReason('path_only_lines'),
      duplicate_rows: countReason('duplicate_rows'),
      transport_errors: arms.filter((a) => ['missing', 'transport_error', 'arguments_mismatch'].some((s) => a.reasons.includes(s))).length,
      discovery_state_mismatch: countReason('discovery_state'),
    },
    upstream_calls: Object.keys(records).length,
    raw_directory: 'spikes/s0/captures/raw/007-scope-v2 (git-ignored; response text stays there)',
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
  const plan = JSON.parse(planText);
  const truth = JSON.parse(truthText);
  const records = loadRecords(opt('raw'));
  const scored = scoreRun({ plan, records, truth });
  const evidence = buildEvidence({
    plan, truth, probePlanText, planText, truthText, records, scored,
    fixtureSha: truth.revision,
    env: { engine: 'ripgrep 14.1.0 on PATH (probe environment)' },
  });
  writeFileSync(opt('out'), `${JSON.stringify(evidence, null, 2)}\n`);
  console.log(JSON.stringify({ result: scored.result, stop: scored.stop, stop_arm: scored.stop_arm, by_gt: scored.by_gt, invariants: evidence.invariants }, null, 2));
}
