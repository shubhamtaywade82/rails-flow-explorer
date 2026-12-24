#!/usr/bin/env node
// E-LEX scorer, protocol v1.2. Reads raw records from git-ignored run directories and writes structured evidence only:
// paths, lines, counts, booleans and hashes. No response text is written.
// Usage: node score-lexical.mjs --plan <plan.json> --manifest <expected-results.yml> --fixture <worktree>
//          --out <evidence.json> --run <dir> [--run <retry-dir>]
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  GATE_MIN_FOUND, MANIFEST_SHA256, PROTOCOL_VERSION, REVISION, TARGET_COUNT, TARGETS, TOP_N, fixturePasses, fixtureState,
} from './lib-lexical.mjs';
import { classify, decide, scoreQuery, scoreStep, scoreTargets } from './score-core.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CODE_FILES = ['lib-lexical.mjs', 'score-core.mjs', 'score-lexical.mjs'];
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const codeHashes = () => Object.fromEntries(CODE_FILES.map((f) => [f, sha256(readFileSync(join(HERE, f), 'utf8'))]));

function parseArgs(argv) {
  const opts = { runs: [] };
  for (let i = 0; i < argv.length; i += 2) {
    if (argv[i] === '--run') opts.runs.push(resolve(argv[i + 1]));
    else opts[argv[i].slice(2)] = argv[i + 1];
  }
  return opts;
}

// Section 6.3: records are matched by name, because the probe renumbers steps within a retry plan.
export function attemptsFor(step, runs) {
  const pattern = new RegExp(`^\\d{3}-${step.name}\\.json$`);
  return runs.map((dir, j) => {
    const files = readdirSync(dir).filter((f) => pattern.test(f));
    if (files.length > 1) return { attempt: j + 1, status: 'duplicate_records' };
    if (files.length === 0) return { attempt: j + 1, status: 'missing' };
    const record = JSON.parse(readFileSync(join(dir, files[0]), 'utf8'));
    return { attempt: j + 1, ...classify(step, record) };
  });
}

function preflightPassed(dir) {
  const file = join(dir, 'preflight-lexical.json');
  return existsSync(file) && JSON.parse(readFileSync(file, 'utf8')).passed === true;
}

// Section 5.5: a selected path absent at REVISION is a phantom.
function phantomChecker(fixture) {
  const cache = new Map();
  return (path) => {
    if (!cache.has(path)) {
      let exists = true;
      try {
        execFileSync('git', ['-C', fixture, 'cat-file', '-e', `${REVISION}:${path}`], { stdio: 'ignore' });
      } catch {
        exists = false;
      }
      cache.set(path, !exists);
    }
    return cache.get(path);
  };
}

const isTargetOf = (query, path) => TARGETS.some((t) => t.query === query && t.file === path);

function queryEvidence(q, phantom) {
  return {
    query: q.query,
    status: q.status,
    short_list: q.selected.length < TOP_N,
    truncated_tokens: q.truncated_tokens,
    selected: q.selected.map((s) => ({ ...s, phantom: phantom(s.path) })),
    irrelevant_top10: q.selected
      .filter((s) => !isTargetOf(q.query, s.path))
      .slice(0, 10)
      .map((s) => ({ position: s.position, path: s.path })),
  };
}

function buildEvidence(ctx) {
  const { opts, planText, manifestText, rows, queries, targets, post, postOk, decision, preflightOk, phantom } = ctx;
  return {
    experiment: '004-lexical',
    stage: 'E-LEX',
    protocol: `${PROTOCOL_VERSION} (APPROVED)`,
    fixture_commit_sha: REVISION,
    code_sha256: codeHashes(),
    plan_sha256: sha256(planText),
    manifest_sha256: sha256(manifestText),
    runs: opts.runs.map((r) => r.split('/').pop()),
    preflight_passed: preflightOk,
    post_run_fixture: { passed: postOk, state: post },
    stop: decision.stop,
    result: decision.result,
    gate: {
      threshold: `${GATE_MIN_FOUND}/${TARGET_COUNT}`,
      top_n: TOP_N,
      found: decision.found,
      evaluable: decision.evaluable,
      of: TARGET_COUNT,
      sufficient_alone: false,
    },
    candidate_denominator: [...queries.values()].reduce((n, q) => n + q.selected.length, 0),
    targets,
    queries: [...queries.values()].map((q) => queryEvidence(q, phantom)),
    token_calls: rows.map(({ list, ...r }) => ({ ...r, list })),
  };
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const planText = readFileSync(opts.plan, 'utf8');
  const steps = JSON.parse(planText).map((s, i) => ({ ...s, seq: String(i + 1).padStart(3, '0') }));
  const manifestText = readFileSync(opts.manifest, 'utf8');
  const manifestOk = sha256(manifestText) === MANIFEST_SHA256 && TARGETS.every((t) => manifestText.includes(t.file));
  const preflightOk = preflightPassed(opts.runs[0]);
  const rows = steps.map((s) => scoreStep(s, attemptsFor(s, opts.runs)));
  const queryNames = [...new Set(steps.map((s) => s.query))];
  const queries = new Map(queryNames.map((q) => [q, scoreQuery(q, rows.filter((r) => r.query === q))]));
  const targets = scoreTargets(queries);
  const post = fixtureState(opts.fixture);
  const postOk = fixturePasses(post);
  const decision = decide({ rows, targets, manifestOk, preflightOk, postOk });
  const evidence = buildEvidence({
    opts, planText, manifestText, rows, queries, targets, post, postOk, decision, preflightOk,
    phantom: phantomChecker(opts.fixture),
  });
  writeFileSync(opts.out, `${JSON.stringify(evidence, null, 2)}\n`);
  console.log(JSON.stringify({ result: decision.result, stop: decision.stop, found: decision.found, evaluable: decision.evaluable }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
