import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import process from 'node:process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WORKSPACE_PREFIX, createWorkspace, isOwnedWorkspace, refuseTargetArgument, removeWorkspace } from './e2e-workspace-guard.mjs';

// Every test works inside sandboxes it creates itself. The cleanup removes only those sandboxes.
const sandboxes = [];
const sandbox = () => {
  const dir = mkdtempSync(join(tmpdir(), 'rfe-guard-test-'));
  sandboxes.push(dir);
  return dir;
};
after(() => {
  for (const dir of sandboxes) rmSync(dir, { recursive: true, force: true });
});

// An unrelated directory with one file. It must survive every refused operation.
const unrelated = (root, name) => {
  const dir = join(root, name);
  mkdirSync(dir);
  const file = join(dir, 'keep.txt');
  writeFileSync(file, 'unrelated');
  return { dir, file };
};

test('createWorkspace makes a new prefixed directory directly under the root', () => {
  const root = sandbox();
  const dir = createWorkspace(root);
  assert.equal(dirname(dir), realpathSync(root));
  assert.ok(dir.slice(dir.lastIndexOf('/') + 1).startsWith(WORKSPACE_PREFIX));
  assert.equal(isOwnedWorkspace(dir, root), true);
});

test('each call creates a distinct workspace', () => {
  const root = sandbox();
  assert.notEqual(createWorkspace(root), createWorkspace(root));
});

test('no target path is accepted: any positional argument is refused', () => {
  assert.doesNotThrow(() => refuseTargetArgument(['node', 'check.mjs']));
  for (const target of ['.', '..', '/', tmpdir(), process.cwd()]) {
    assert.throws(() => refuseTargetArgument(['node', 'check.mjs', target]), /takes no target path/);
  }
});

test('isOwnedWorkspace refuses unsafe targets', () => {
  const root = sandbox();
  const { dir } = unrelated(root, 'unrelated');
  const foreign = join(sandbox(), `${WORKSPACE_PREFIX}foreign`);
  mkdirSync(foreign);
  for (const target of ['.', '/', tmpdir(), dir, foreign, root, join(root, 'missing')]) {
    assert.equal(isOwnedWorkspace(target, root), false, target);
  }
});

test('a symlink to a real workspace is not an owned workspace', () => {
  const root = sandbox();
  const ws = createWorkspace(root);
  const link = join(root, `${WORKSPACE_PREFIX}link`);
  symlinkSync(ws, link);
  assert.equal(isOwnedWorkspace(link, root), false);
});

test('removeWorkspace refuses unrelated directories and leaves their contents intact', () => {
  const root = sandbox();
  const { dir, file } = unrelated(root, 'unrelated');
  assert.throws(() => removeWorkspace(dir, root), /not a workspace created by this check/);
  assert.equal(existsSync(file), true);
});

test('removeWorkspace refuses a symlink and leaves its target workspace in place', () => {
  const root = sandbox();
  const ws = createWorkspace(root);
  const link = join(root, `${WORKSPACE_PREFIX}link`);
  symlinkSync(ws, link);
  assert.throws(() => removeWorkspace(link, root), /not a workspace created by this check/);
  assert.equal(existsSync(ws), true);
});

test('removeWorkspace refuses a prefixed directory this process did not create', () => {
  const root = sandbox();
  const foreign = join(root, `${WORKSPACE_PREFIX}preexisting`);
  mkdirSync(foreign);
  const file = join(foreign, 'keep.txt');
  writeFileSync(file, 'unrelated');
  assert.throws(() => removeWorkspace(foreign, root), /was not created by this process/);
  assert.equal(existsSync(file), true);
});

test('removeWorkspace refuses a same-named directory recreated after removal', () => {
  const root = sandbox();
  const ws = createWorkspace(root);
  removeWorkspace(ws, root);
  mkdirSync(ws);
  const file = join(ws, 'keep.txt');
  writeFileSync(file, 'unrelated');
  assert.throws(() => removeWorkspace(ws, root), /was not created by this process/);
  assert.equal(existsSync(file), true);
});

test('removeWorkspace removes its own workspace and no sibling', () => {
  const root = sandbox();
  const { file } = unrelated(root, 'unrelated');
  const ws = createWorkspace(root);
  removeWorkspace(ws, root);
  assert.equal(existsSync(ws), false);
  assert.equal(existsSync(file), true);
});

test('the check source takes no target path and creates its workspace through the guard', () => {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'e2e-cli-check-v221.mjs'), 'utf8');
  assert.doesNotMatch(src, /process\.argv\[2\]/);
  assert.doesNotMatch(src, /\?\?\s*'\.'/);
  assert.match(src, /^refuseTargetArgument\(process\.argv\);$/m);
  assert.match(src, /^const work = createWorkspace\(\);$/m);
  assert.doesNotMatch(src, /rmSync\(work/);
});
