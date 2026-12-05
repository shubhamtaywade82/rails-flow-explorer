#!/usr/bin/env node
// E-SCOPE v2.2.1 I/O wrapper. Reads the raw records and the v2.2.1 run status, scores them with score-scope-v221.mjs, and writes
// structured evidence with a consistency section. No response text is written.
// Usage: node run-score-scope-v221.mjs --plan plan.json --truth ground-truth-scope-v2.yml --probe-plan probe-plan.json --raw <dir> --out <evidence.json>
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadRecordsV22, buildEvidenceV22 } from './run-score-scope-v22.mjs';
import { scoreRunV221 } from './score-scope-v221.mjs';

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
  const runStatus = JSON.parse(readFileSync(resolve(rawDir, 'run-status-v221.json'), 'utf8'));
  const records = loadRecordsV22(rawDir);
  const scored = scoreRunV221({ plan, records, truth, runStatus });
  const evidence = buildEvidenceV22({ plan, truth, planText, truthText, probePlanText, records, runStatus, scored, rawDirName: opt('raw-name') });
  evidence.protocol = 'v2.2.1';
  evidence.consistency_problems = scored.consistency_problems ?? [];
  writeFileSync(opt('out'), `${JSON.stringify(evidence, null, 2)}\n`);
  console.log(JSON.stringify({ result: scored.result, stop: scored.stop, consistency_problems: evidence.consistency_problems }, null, 2));
}
