#!/usr/bin/env node
// Scores B1 raw responses against expected-truth.json, using the pre-registered rules in scoring-rules.json.
// Usage: node score-b1.mjs <raw-b1-dir> <out-json>
// Emits structured evidence only: step names, fixture-relative paths, line numbers and booleans. No source text.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const [rawArg, outArg] = process.argv.slice(2);
const RAW = resolve(rawArg);
const plan = JSON.parse(readFileSync(join(HERE, 'plan-b1-definition-class.json'), 'utf8'));
const truth = JSON.parse(readFileSync(join(HERE, 'expected-truth.json'), 'utf8'));
const ENTRY = /^(\S+?\.rb):(\d+): (.*)$/gm;
const COUNT = /\*\*(\d+) match(?:es)?\*\*, showing (\d+)/;
const BOOT = /App boot failed \((\w+(?:::\w+)*)/;

const loadRecord = (seq, name) => JSON.parse(readFileSync(join(RAW, `${seq}-${name}.json`), 'utf8'));
const textOf = (record) => (record.response?.result?.content ?? []).map((c) => c.text ?? '').join('\n');
const entriesOf = (text) => [...text.matchAll(ENTRY)].map((m) => ({ file: m[1], line: Number(m[2]), text: m[3] }));
const truthHitsFor = (step) => {
  const table = step.arguments.match_type === 'definition' ? truth.definitions : truth.classes;
  return table[step.arguments.pattern] ?? [];
};
const filesOf = (exp) => (Array.isArray(exp.file) ? exp.file : [exp.file]);

function requiredHits(step, entries) {
  return step.expected.flatMap((exp) => filesOf(exp).map((file) => {
    const hit = truthHitsFor(step).find((h) => h.file === file);
    const match = entries.find((e) => e.file === file && e.line === hit?.line);
    return {
      file,
      line: hit?.line ?? null,
      symbol: exp.symbol,
      found: Boolean(match),
      qualified_in_entry: Boolean(match?.text.includes(exp.symbol)),
    };
  }));
}

function scoreStep(step, index) {
  const seq = String(index + 1).padStart(3, '0');
  const record = loadRecord(seq, step.name);
  const text = textOf(record);
  const entries = entriesOf(text);
  const count = COUNT.exec(text);
  const required = requiredHits(step, entries);
  const requiredKeys = new Set(required.map((r) => `${r.file}:${r.line}`));
  return {
    seq,
    name: step.name,
    frozen_case: step.frozen_case,
    match_type: step.arguments.match_type,
    reported_matches: count ? Number(count[1]) : null,
    shown: count ? Number(count[2]) : entries.length,
    truncated: count ? Number(count[1]) > Number(count[2]) : false,
    static_boot_error: BOOT.exec(text)?.[1] ?? null,
    entries_parsed: entries.length,
    irrelevant_entries: entries.filter((e) => !requiredKeys.has(`${e.file}:${e.line}`)).length,
    duration_ms: record.durationMs,
    required,
  };
}

function totals(rows) {
  const req = rows.flatMap((r) => r.required);
  return {
    steps: rows.length,
    cases_fully_identified: rows.filter((r) => r.required.every((q) => q.found && q.qualified_in_entry)).length,
    required_hits: req.length,
    found: req.filter((r) => r.found).length,
    missing: req.filter((r) => !r.found).length,
    found_without_qualified_identity: req.filter((r) => r.found && !r.qualified_in_entry).length,
    irrelevant_entries: rows.reduce((n, r) => n + r.irrelevant_entries, 0),
    truncated_steps: rows.filter((r) => r.truncated).map((r) => r.name),
  };
}

const rows = plan.map(scoreStep);
const t = totals(rows);
const bootClasses = [...new Set(rows.map((r) => r.static_boot_error).filter(Boolean))];
const evidence = {
  experiment: '003-booted-b1',
  stage: 'B1',
  fixture_commit_sha: truth.fixture_commit_sha,
  served_mode: bootClasses.length ? 'static fallback (app boot failed)' : 'runtime',
  static_boot_error_classes: bootClasses,
  observed_entry_format: '<fixture-relative file>:<line>: <source line>; no symbol field',
  rules: 'scoring-rules.json (pre-registered before the first upstream call)',
  totals: t,
  symbol_metadata_coverage: Number((t.cases_fully_identified / t.steps).toFixed(2)),
  decision: t.missing === 0 && t.found_without_qualified_identity === 0
    ? 'B1 meets thresholds in booted mode; B2 is not authorized by approval 003'
    : `STOP symbol-resolution work: qualified identity missing for ${t.steps - t.cases_fully_identified} of ${t.steps} cases; B2 not run; symbol_resolution NO_GO`,
  stop_rule: {
    requirement: 'every required hit found at file+line AND carrying a qualified symbol identity',
    pass: t.missing === 0 && t.found_without_qualified_identity === 0,
    fail_action: 'stop symbol-resolution work; record NO_GO for upstream symbol resolution; no local resolver, regex or Prism fallback',
  },
  per_step: rows,
};
writeFileSync(resolve(outArg), `${JSON.stringify(evidence, null, 2)}\n`);
console.log(JSON.stringify({ totals: t, stop_rule_pass: evidence.stop_rule.pass, served_mode: evidence.served_mode }, null, 2));
