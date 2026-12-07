import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import {
  REPO_ROOT,
  frozenInputPaths,
  listFrozenInputs,
  resolveInputPath,
  verifyFrozenInputs,
} from './frozen-inputs.mjs';

const roots = [];
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const sha256 = (text) => createHash('sha256').update(text).digest('hex');

// A temporary repository holding `files` (path -> text) and one freeze manifest that pins them. `pins` overrides the
// hash for a path, so a test can pin a value that does not match the file.
function makeRepo(files, { pins = {}, base, manifestKeys } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'rfe-frozen-test-'));
  roots.push(root);
  const map = {};
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(join(root, dirname(rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
    map[manifestKeys?.[rel] ?? rel] = pins[rel] ?? sha256(text);
  }
  mkdirSync(join(root, 'freeze'), { recursive: true });
  writeFileSync(join(root, 'freeze', 'freeze.json'), JSON.stringify({ frozen_inputs_sha256: map }));
  const entry = { manifest: 'freeze/freeze.json', sections: ['frozen_inputs_sha256'], ...(base ? { base } : {}) };
  return { root, registry: [entry] };
}

describe('registered frozen inputs in this repository', () => {
  test('every registered frozen input exists and matches its manifest hash', () => {
    const report = verifyFrozenInputs(REPO_ROOT);
    const problems = report.results.filter((r) => r.status !== 'ok').map((r) => `${r.status} ${r.path}`);
    assert.deepEqual(problems, []);
    assert.ok(report.results.length > 0, 'the registry must not be empty');
  });

  test('lint exclusions are exactly the registered frozen input paths', () => {
    const paths = [...new Set(listFrozenInputs(REPO_ROOT).map((i) => i.path))].sort();
    assert.deepEqual(frozenInputPaths(REPO_ROOT), paths);
  });
});

describe('verification of a temporary repository', () => {
  test('matching inputs verify', () => {
    const { root, registry } = makeRepo({ 'a.mjs': 'export const a = 1;\n' });
    const report = verifyFrozenInputs(root, registry);
    assert.equal(report.ok, true);
    assert.equal(report.results[0].status, 'ok');
  });

  test('a changed frozen input is reported as a mismatch', () => {
    const { root, registry } = makeRepo({ 'a.mjs': 'changed\n' }, { pins: { 'a.mjs': sha256('original\n') } });
    const report = verifyFrozenInputs(root, registry);
    assert.equal(report.ok, false);
    assert.equal(report.results[0].status, 'mismatch');
  });

  test('a missing frozen input is reported as missing', () => {
    const { root, registry } = makeRepo({ 'a.mjs': 'x\n' });
    rmSync(join(root, 'a.mjs'));
    assert.equal(verifyFrozenInputs(root, registry).results[0].status, 'missing');
  });

  test('base-relative keys resolve under the base directory', () => {
    const { root, registry } = makeRepo(
      { 'exp/a.mjs': 'a\n' },
      { base: 'exp', manifestKeys: { 'exp/a.mjs': 'a.mjs' } },
    );
    const inputs = listFrozenInputs(root, registry);
    assert.deepEqual(inputs.map((i) => i.path), ['exp/a.mjs']);
    assert.equal(verifyFrozenInputs(root, registry).ok, true);
  });
});

describe('path and manifest safety', () => {
  const entry = { manifest: 'm.json', sections: [] };

  test('keys that leave the repository are refused', () => {
    for (const key of ['../outside.mjs', 'a/../../outside.mjs', '/etc/passwd', '']) {
      assert.throws(() => resolveInputPath(entry, key), /escapes the repository/, key);
    }
  });

  test('base-relative keys that climb out of the repository are refused', () => {
    assert.throws(() => resolveInputPath({ ...entry, base: 'exp' }, '../../outside.mjs'), /escapes the repository/);
  });

  test('a manifest hash that is not a sha256 hex digest is rejected', () => {
    const { root, registry } = makeRepo({ 'a.mjs': 'x\n' }, { pins: { 'a.mjs': 'not-a-hash' } });
    assert.throws(() => listFrozenInputs(root, registry), /not a sha256 hex digest/);
  });

  test('a section that is absent from the manifest is rejected', () => {
    const { root } = makeRepo({ 'a.mjs': 'x\n' });
    const registry = [{ manifest: 'freeze/freeze.json', sections: ['no_such_section'] }];
    assert.throws(() => listFrozenInputs(root, registry), /missing or not an object/);
  });
});
