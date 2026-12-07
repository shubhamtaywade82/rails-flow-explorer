#!/usr/bin/env node
// Local end-to-end check of the v2.2.1 harness: runner -> raw directory -> CLI wrapper. A fake server stands in for the
// upstream, so no upstream call is made. It is a harness check only; its output is never experimental evidence.
// Revision E-SCOPE-v2.2.1-safety.1: the check never deletes a caller-provided directory. It creates and removes its own workspace.
// Usage: node e2e-cli-check-v221.mjs   (no arguments: it creates and then removes its own temporary workspace)
import console from 'node:console';
import { execFileSync } from 'node:child_process';
import process from 'node:process';
import { readFileSync, writeFileSync, mkdirSync, rmSync, copyFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runScope } from './run-scope-v221.mjs';
import { createWorkspace, isOwnedWorkspace, refuseTargetArgument, removeWorkspace } from './e2e-workspace-guard.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
refuseTargetArgument(process.argv);
const work = createWorkspace();
process.on('exit', () => {
  if (isOwnedWorkspace(work)) removeWorkspace(work);
});
const probePlan = JSON.parse(readFileSync(join(HERE, 'probe-plan.json'), 'utf8'));
const truth = JSON.parse(readFileSync(join(HERE, 'ground-truth-scope-v2.yml'), 'utf8'));
const plan = JSON.parse(readFileSync(join(HERE, 'plan.json'), 'utf8'));
const text = (t) => ({ result: { content: [{ type: 'text', text: t }], isError: false } });

// Served response text for each planned arm, built from the oracle expectation (synthetic, for the harness check only).
const body = (a) => {
  const e = truth.arms.find((x) => x.id === (a.baseline ?? a.id));
  const rows = (es) => es.map((x) => `${x.path}:${x.line}: s`).join('\n');
  if (a.kind === 'refusal_not_found') return `Path not found: ${a.args.path}. Top-level directories: app, bin`;
  if (a.kind === 'refusal_not_allowed') return `Path not allowed: ${a.args.path}`;
  if (a.kind === 'negative') return `No results found for '${a.args.pattern}' in ${e.label}.`;
  if (a.kind === 'positive') return `**${e.entries.length === 1 ? '1 match' : `${e.entries.length} matches`}**${a.args.path ? ` in ${a.args.path}` : ''}, showing ${e.entries.length}\n${rows(e.entries)}`;
  const hint = e.hint ? `\n_Showing ${e.hint.from}-${e.hint.to} of 200+ lines. Use offset:${e.hint.next} for next page._` : '';
  return `**200+ matches - first 200 lines scanned**${e.label ? ` in ${e.label}` : ''}, showing ${e.header.shown}\n${rows(e.entries)}${hint}`;
};
const bodyFor = (name) => body(plan.find((a) => a.id === name));

// Fake server that answers each planned call from the synthetic text. The tier probe answers as a served runtime.
const fakeServer = () => {
  let n = 0;
  return {
    stderr: ['[rails-ai-context] MCP server started (stdio transport)'],
    sink: { end() {} },
    child: { kill() {} },
    notify() {},
    async request(method, params) {
      if (method === 'initialize') return { result: {} };
      if (params.name === 'rails_runtime_info') return text('# Runtime Info\n\n## Connection Pool\n\n_counts_');
      const step = probePlan[n];
      n += 1;
      const isDt = step.name === 'DT-01';
      const arm = plan.find((x) => x.id === (isDt ? 'TR-01' : step.name));
      const reply = text(bodyFor(isDt ? 'TR-01' : step.name));
      if (arm.kind === 'refusal_not_allowed') reply.result.isError = true;   // not-allowed paths are error responses
      return reply;
    },
  };
};
const localOk = () => ({ fixture_head_is_revision: true, fixture_tracked_clean: true, no_banner_text_in_tracked_rb: true, ruby_3_4_9: true, bundler_2_6_9: true, bundle_check: true, gem_5_39_1: true, gem_sha256_matches: true });

const rawDir = join(work, 'raw');
mkdirSync(rawDir, { recursive: true });
const status = await runScope({ plan: probePlan, rawDir, deps: { localChecks: localOk, waitForBoot: async () => ({ started: true, boot_ms: 1, static_lines: [] }), startServer: () => fakeServer() } });
if (status.stop !== null || status.calls_made !== 19) throw new Error(`runner did not complete: ${JSON.stringify(status)}`);

const cli = (dir, name) => {
  const out = join(work, `evidence-${name}.json`);
  execFileSync('node', [join(HERE, 'run-score-scope-v221.mjs'), '--plan', join(HERE, 'plan.json'), '--truth', join(HERE, 'ground-truth-scope-v2.yml'), '--probe-plan', join(HERE, 'probe-plan.json'), '--raw', dir, '--out', out], { encoding: 'utf8' });
  return JSON.parse(readFileSync(out, 'utf8'));
};
const copyDir = (name, edit) => {
  const dir = join(work, name);
  mkdirSync(dir);
  for (const f of readdirSync(rawDir)) copyFileSync(join(rawDir, f), join(dir, f));
  edit(dir);
  return dir;
};

const cases = {
  clean: rawDir,
  missing_request: copyDir('missing', (d) => rmSync(join(d, '019-DT-01.json'))),
  duplicate_and_missing: copyDir('dup', (d) => {
    copyFileSync(join(d, '007-SC-07.json'), join(d, '008-SC-07.json'));
    rmSync(join(d, '008-SC-08.json'));
  }),
};
const summary = {};
for (const [name, dir] of Object.entries(cases)) {
  const ev = cli(dir, name);
  summary[name] = { protocol: ev.protocol, result: ev.result, stop: ev.stop, consistency_problems: ev.consistency_problems, calls_made: ev.runner.calls_made, arms: ev.arms.length };
}
const ok = summary.clean.result === 'GO' && summary.clean.consistency_problems.length === 0
  && summary.missing_request.result === 'INCONCLUSIVE' && summary.missing_request.stop === 'consistency_failed'
  && summary.duplicate_and_missing.result === 'INCONCLUSIVE' && summary.duplicate_and_missing.stop === 'consistency_failed'
  && summary.duplicate_and_missing.consistency_problems.includes('position 8 is SC-07, planned SC-08');
writeFileSync(join(work, 'e2e-summary.json'), `${JSON.stringify({ pass: ok, summary }, null, 2)}\n`);
console.log(JSON.stringify({ pass: ok, summary }, null, 2));
if (!ok) process.exitCode = 1;
