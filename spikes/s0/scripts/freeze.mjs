#!/usr/bin/env node
// RFE-CAP-S0 freeze runner. Verifies the manifests and their provenance, then writes the immutable
// first capture (captures/000-freeze.json). Calls no upstream search tool. A failed check refuses
// and writes nothing.
//
// Usage: node spikes/s0/scripts/freeze.mjs --app-path /absolute/path/to/expense_pro
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SPIKE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO = resolve(SPIKE, '..', '..');
const MANIFESTS = {
  expected_results: 'spikes/s0/ground-truth/expected-results.yml',
  thresholds: 'spikes/s0/ground-truth/thresholds.yml',
};
const PLACEHOLDERS = ['BASE_SHA', 'FIXTURE_SHA', 'FILL_ACTUAL_CAPABILITY', 'FROZEN_BEFORE_SEARCH'];
const SHA40 = /^[0-9a-f]{40}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const APP_ORIGIN = /shubhamtaywade82\/expense_pro(\.git)?$/i;

class Refusal extends Error {}
const refuse = (message) => { throw new Refusal(message); };
const check = (ok, message) => { if (!ok) refuse(message); };
const run = (cmd, args, options = {}) =>
  execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...options }).trim();
const git = (args, cwd = REPO) => run('git', args, { cwd });
const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');
const flag = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const readYaml = (rel) =>
  JSON.parse(run('ruby', ['-ryaml', '-rjson', '-e', 'puts JSON.generate(YAML.load_file(ARGV[0]))', join(REPO, rel)]));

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

function verifyCommittedTogether() {
  const paths = Object.values(MANIFESTS);
  const last = git(['log', '-1', '--format=%H', '--', ...paths]);
  for (const p of paths) {
    check(git(['log', '-1', '--format=%H', '--', p]) === last,
      `${p} was last changed in a different commit; manifests must be committed together`);
  }
  return last;
}

function verifyStatus(expected, thresholds) {
  check(expected.status === 'APPROVED' && thresholds.status === 'APPROVED',
    `both manifests must have status APPROVED (found ${expected.status} / ${thresholds.status})`);
  check(expected.experiment_id === thresholds.experiment_id, 'experiment IDs differ between manifests');
}

function verifyRevisions(expected, appPath) {
  const { base_app: base, fixture_app: fixture } = expected.revisions;
  check(SHA40.test(base.commit_sha) && SHA40.test(fixture.commit_sha), 'revision SHAs must be full 40-character hex');
  check(fixture.parent_sha === base.commit_sha, 'fixture parent_sha must equal base commit_sha');
  check(APP_ORIGIN.test(git(['config', '--get', 'remote.origin.url'], appPath)),
    'app path origin is not shubhamtaywade82/expense_pro');
  git(['cat-file', '-e', `${base.commit_sha}^{commit}`], appPath);
  git(['cat-file', '-e', `${fixture.commit_sha}^{commit}`], appPath);
  check(git(['log', '-1', '--format=%P', fixture.commit_sha], appPath) === base.commit_sha,
    `fixture ${fixture.commit_sha} is not a direct child of base ${base.commit_sha}`);
  const remote = git(['ls-remote', 'origin', `refs/heads/${fixture.branch}`], appPath).split(/\s+/)[0] || 'missing';
  check(remote === fixture.commit_sha, `remote ${fixture.branch} is ${remote}, expected ${fixture.commit_sha}`);
}

function verifyUpstream(expected) {
  const u = expected.upstream;
  check(u.gem === 'rails-ai-context' && u.version === '5.39.1',
    `upstream must pin rails-ai-context 5.39.1 (found ${u.gem} ${u.version})`);
  check(SHA256.test(u.gem_sha256), 'upstream gem_sha256 must be 64-character hex');
  const dir = mkdtempSync(join(tmpdir(), 's0-gem-'));
  try {
    run('gem', ['fetch', u.gem, '-v', u.version], { cwd: dir });
    const actual = sha256(readFileSync(join(dir, `${u.gem}-${u.version}.gem`)));
    check(actual === u.gem_sha256, `fetched gem sha256 ${actual} does not match pinned ${u.gem_sha256}`);
    return { ...u, gem_sha256_verified: true };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function buildRecord({ expected, hashes, manifestCommit, upstream, appPath }) {
  const { base_app: base, fixture_app: fixture } = expected.revisions;
  return {
    experiment_id: expected.experiment_id,
    status: 'frozen',
    rfe_head_sha: git(['rev-parse', 'HEAD']),
    manifest_commit_sha: manifestCommit,
    application: {
      repository: 'shubhamtaywade82/expense_pro',
      app_path: appPath,
      base_branch: base.branch,
      base_commit_sha: base.commit_sha,
      fixture_branch: fixture.branch,
      fixture_commit_sha: fixture.commit_sha,
      fixture_remote_verified: true,
    },
    upstream,
    manifests: hashes,
    placeholder_validation: { passed: true, remaining_placeholders: [] },
    pre_search_validation: { passed: true, first_capture: true, upstream_search_invocations: 0 },
    frozen_at: new Date().toISOString(),
  };
}

function writeOnce(freezePath, record, hashes) {
  if (existsSync(freezePath)) {
    const prev = JSON.parse(readFileSync(freezePath, 'utf8'));
    const unchanged = prev.manifests.expected_results.sha256 === hashes.expected_results.sha256
      && prev.manifests.thresholds.sha256 === hashes.thresholds.sha256;
    check(unchanged, `${record.experiment_id} is already frozen with different manifest hashes; use a new experiment ID`);
    return `already frozen, manifest hashes unchanged: ${freezePath}`;
  }
  mkdirSync(dirname(freezePath), { recursive: true });
  writeFileSync(freezePath, `${JSON.stringify(record, null, 2)}\n`, { flag: 'wx' });
  return `FROZEN: ${freezePath}`;
}

function main() {
  const appPath = flag('app-path');
  check(appPath, '--app-path is required; no default checkout is assumed');
  const hashes = verifyManifests();
  const expected = readYaml(MANIFESTS.expected_results);
  const thresholds = readYaml(MANIFESTS.thresholds);
  verifyStatus(expected, thresholds);
  const manifestCommit = verifyCommittedTogether();
  verifyRevisions(expected, appPath);
  const upstream = verifyUpstream(expected);
  const freezePath = join(SPIKE, 'captures', '000-freeze.json');
  const record = buildRecord({ expected, hashes, manifestCommit, upstream, appPath });
  return writeOnce(freezePath, record, hashes);
}

try {
  console.log(main());
} catch (err) {
  const kind = err instanceof Refusal ? 'REFUSED' : 'REFUSED (error)';
  console.error(`${kind}: ${String(err.message).split('\n')[0]}`);
  process.exit(1);
}
