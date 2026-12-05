#!/usr/bin/env node
// RFE-CAP-S0 freeze runner. Verifies the manifests, then writes the immutable first capture.
// Calls no upstream tool. Any failed check refuses and writes nothing.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SPIKE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO = resolve(SPIKE, '..', '..');
const MANIFESTS = {
  expected_results: 'spikes/s0/ground-truth/expected-results.yml',
  thresholds: 'spikes/s0/ground-truth/thresholds.yml',
};
const PLACEHOLDERS = ['BASE_SHA', 'FIXTURE_SHA', 'FILL_ACTUAL_CAPABILITY', 'FROZEN_BEFORE_SEARCH'];
const SHA = /^[0-9a-f]{40}$/;

class Refusal extends Error {}
const refuse = (message) => { throw new Refusal(message); };
const check = (ok, message) => { if (!ok) refuse(message); };
const run = (cmd, args, cwd = REPO) =>
  execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const git = (args, cwd = REPO) => run('git', args, cwd);
const readYaml = (rel) =>
  JSON.parse(run('ruby', ['-ryaml', '-rjson', '-e', 'puts JSON.generate(YAML.load_file(ARGV[0]))', join(REPO, rel)]));
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const flag = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};

function verifyManifests() {
  const hashes = {};
  for (const [name, rel] of Object.entries(MANIFESTS)) {
    try { git(['ls-files', '--error-unmatch', '--', rel]); } catch { refuse(`${rel} is not tracked`); }
    check(git(['status', '--porcelain', '--', rel]) === '', `${rel} has staged or unstaged changes`);
    const text = readFileSync(join(REPO, rel), 'utf8');
    for (const placeholder of PLACEHOLDERS) {
      check(!text.includes(placeholder), `${rel} still contains placeholder ${placeholder}`);
    }
    hashes[name] = { path: rel, sha256: sha256(text), tracked: true, clean: true };
  }
  return hashes;
}

function verifyRevisions(expected, appPath) {
  const { base_app: base, fixture_app: fixture } = expected.revisions;
  check(SHA.test(base.commit_sha) && SHA.test(fixture.commit_sha), 'revision SHAs must be full 40-character hex');
  check(fixture.parent_sha === base.commit_sha, 'fixture parent_sha must equal base commit_sha');
  git(['cat-file', '-e', `${base.commit_sha}^{commit}`], appPath);
  const parents = git(['log', '-1', '--format=%P', fixture.commit_sha], appPath);
  check(parents === base.commit_sha, `fixture ${fixture.commit_sha} is not a direct child of base ${base.commit_sha}`);
}

function main() {
  const appPath = flag('app-path', '/home/user/expense_pro');
  const hashes = verifyManifests();
  const expected = readYaml(MANIFESTS.expected_results);
  const thresholds = readYaml(MANIFESTS.thresholds);
  check(expected.status === 'APPROVED' && thresholds.status === 'APPROVED',
    `both manifests must have status APPROVED (found ${expected.status} / ${thresholds.status})`);
  check(expected.experiment_id === thresholds.experiment_id, 'experiment IDs differ between manifests');
  verifyRevisions(expected, appPath);

  const freezePath = join(SPIKE, 'captures', '000-freeze.json');
  if (existsSync(freezePath)) {
    const prev = JSON.parse(readFileSync(freezePath, 'utf8'));
    const unchanged = prev.manifests.expected_results.sha256 === hashes.expected_results.sha256
      && prev.manifests.thresholds.sha256 === hashes.thresholds.sha256;
    check(unchanged, `${expected.experiment_id} is already frozen with different manifest hashes; use a new experiment ID`);
    return `already frozen, manifest hashes unchanged: ${freezePath}`;
  }

  const record = {
    experiment_id: expected.experiment_id,
    status: 'frozen',
    manifest_commit_sha: git(['log', '-1', '--format=%H', '--', ...Object.values(MANIFESTS)]),
    application: {
      app_repository: 'shubhamtaywade82/expense_pro',
      base_commit_sha: expected.revisions.base_app.commit_sha,
      fixture_commit_sha: expected.revisions.fixture_app.commit_sha,
    },
    manifests: hashes,
    placeholder_validation: { passed: true, remaining_placeholders: [] },
    pre_search_validation: { passed: true, first_capture: true, upstream_search_invocations: 0 },
    frozen_at: new Date().toISOString(),
  };
  mkdirSync(dirname(freezePath), { recursive: true });
  writeFileSync(freezePath, `${JSON.stringify(record, null, 2)}\n`, { flag: 'wx' });
  return `FROZEN: ${freezePath}`;
}

try {
  console.log(main());
} catch (err) {
  const kind = err instanceof Refusal ? 'REFUSED' : 'REFUSED (error)';
  console.error(`${kind}: ${String(err.message).split('\n')[0]}`);
  process.exit(1);
}
