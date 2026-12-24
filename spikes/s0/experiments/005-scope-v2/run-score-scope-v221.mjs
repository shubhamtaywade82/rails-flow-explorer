#!/usr/bin/env node
// E-SCOPE v2.2.1 I/O wrapper. Reads the raw records in seq order, checks them against the plan, scores them with
// score-scope-v221.mjs, and writes structured evidence with a consistency section. No response text is written.
// Usage: node run-score-scope-v221.mjs --plan plan.json --truth ground-truth-scope-v2.yml --probe-plan probe-plan.json --raw <dir> --out <evidence.json>
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildEvidenceV22 } from './run-score-scope-v22.mjs';
import { scoreRunV221 } from './score-scope-v221.mjs';

const RECORD_FILE = /^(\d{3})-(.+)\.json$/;

// Every raw record file, in seq order. Duplicates are kept, so the consistency check can see them.
export function loadRecordList(dir) {
  return readdirSync(dir)
    .filter((file) => RECORD_FILE.test(file))
    .sort()
    .map((file) => {
      const [, seq] = file.match(RECORD_FILE);
      const record = JSON.parse(readFileSync(resolve(dir, file), 'utf8'));
      return { seq, name: record.name, arguments: record.arguments, record };
    });
}

// Name-keyed records for the arm judgement. Duplicates have already been reported by the consistency check.
export const recordsByName = (recordList) => Object.fromEntries(recordList.map((entry) => [entry.name, entry.record]));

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
  const recordList = loadRecordList(rawDir);
  const scored = scoreRunV221({ plan, recordList, truth, runStatus });
  const rawName = process.argv.includes('--raw-name') ? opt('raw-name') : rawDir.split('/').pop();
  const evidence = buildEvidenceV22({ plan, truth, planText, truthText, probePlanText, records: recordsByName(recordList), runStatus, scored, rawDirName: rawName });
  evidence.protocol = 'v2.2.1';
  evidence.consistency_problems = scored.consistency_problems ?? [];
  writeFileSync(opt('out'), `${JSON.stringify(evidence, null, 2)}\n`);
  console.log(JSON.stringify({ result: scored.result, stop: scored.stop, consistency_problems: evidence.consistency_problems }, null, 2));
}
