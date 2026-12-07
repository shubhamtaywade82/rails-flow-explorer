// Regression test for the E-SCOPE v2.2.1 safety revision. The check used to delete its working directory when it ran with
// no argument from inside that directory. Each test runs the real check from a parent directory that holds a sibling
// sentinel, and asserts that the check's directory, the sibling and the parent are unchanged.
import assert from 'node:assert/strict';
import process from 'node:process';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';

const EXPERIMENT = dirname(fileURLToPath(import.meta.url));
const CHECK = 'e2e-cli-check-v221.mjs';
const SENTINEL_TEXT = 'keep-me';
const CHECK_TIMEOUT_MS = 240_000;
const parents = [];

after(() => {
  for (const dir of parents) rmSync(dir, { recursive: true, force: true });
});

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

// Every entry under dir, recursively, with a content hash for each file: any removal or edit changes the snapshot.
function snapshot(dir) {
  return readdirSync(dir, { recursive: true }).sort().map((rel) => {
    const full = join(dir, rel);
    return statSync(full).isDirectory() ? `${rel}/` : `${rel}:${sha256(readFileSync(full))}`;
  });
}

// A fresh parent holding experiment/ (a copy of this directory), sibling/sentinel.txt and tmp/ (the check's TMPDIR).
function makeParent() {
  const parent = mkdtempSync(join(tmpdir(), 'rfe-e-scope-safety-'));
  parents.push(parent);
  const experiment = join(parent, 'experiment');
  cpSync(EXPERIMENT, experiment, { recursive: true });
  mkdirSync(join(parent, 'sibling'));
  mkdirSync(join(parent, 'tmp'));
  const sentinel = join(parent, 'sibling', 'sentinel.txt');
  writeFileSync(sentinel, SENTINEL_TEXT);
  return { parent, experiment, sentinel, tmp: join(parent, 'tmp') };
}

// Runs the check from the fixture's experiment directory with the given arguments. TMPDIR is the fixture's tmp directory.
function runCheck(fixture, args) {
  return spawnSync(process.execPath, [join(fixture.experiment, CHECK), ...args], {
    cwd: fixture.experiment,
    encoding: 'utf8',
    timeout: CHECK_TIMEOUT_MS,
    env: { ...process.env, TMPDIR: fixture.tmp },
  });
}

test('no-argument run from inside its own directory completes and destroys nothing', () => {
  const fixture = makeParent();
  const before = snapshot(fixture.parent);
  const result = runCheck(fixture, []);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /"pass": true/);
  assert.deepEqual(snapshot(fixture.parent), before);
  assert.equal(readFileSync(fixture.sentinel, 'utf8'), SENTINEL_TEXT);
  assert.deepEqual(readdirSync(fixture.tmp), [], 'the check must remove its own workspace');
});

const refusedArguments = [
  ['"."', () => ['.']],
  ['".." (an ancestor of the script directory)', () => ['..']],
  ['an explicit sibling directory', (fixture) => [join(fixture.parent, 'sibling')]],
];

for (const [label, argumentsFor] of refusedArguments) {
  test(`refuses the argument ${label} and leaves the parent unchanged`, () => {
    const fixture = makeParent();
    const before = snapshot(fixture.parent);
    const result = runCheck(fixture, argumentsFor(fixture));
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /refused/);
    assert.deepEqual(snapshot(fixture.parent), before);
    assert.equal(readFileSync(fixture.sentinel, 'utf8'), SENTINEL_TEXT);
  });
}
