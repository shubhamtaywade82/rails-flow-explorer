// Unit and consistency tests for node-floor.mjs. That module has no side effects, so this file imports it directly. It never
// imports make-freeze-real.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MINIMUM_NODE, assertSupportedRuntime, meetsMinimum, parseVersion } from './node-floor.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

test('the minimum runtime is 24.3.0', () => {
  assert.equal(MINIMUM_NODE, '24.3.0');
});

test('parseVersion accepts plain and v-prefixed releases, and nothing else', () => {
  assert.deepEqual(parseVersion('24.3.0'), [24, 3, 0]);
  assert.deepEqual(parseVersion('v24.22.3'), [24, 22, 3]);
  for (const bad of ['24.3', '24.3.0-rc.1', 'latest', '', undefined]) {
    assert.equal(parseVersion(bad), null, String(bad));
  }
});

test('meetsMinimum rejects 24.0 to 24.2, 23.x and 22.x, and accepts 24.3.0 and later', () => {
  for (const version of ['24.0.0', '24.1.0', '24.2.0', '24.2.99', '23.9.0', '22.18.0', '22.23.5', '21.7.3']) {
    assert.equal(meetsMinimum(version), false, version);
  }
  for (const version of ['24.3.0', 'v24.3.0', '24.22.3', '24.99.0', '25.0.0']) {
    assert.equal(meetsMinimum(version), true, version);
  }
  assert.equal(meetsMinimum('garbage'), false);
});

test('assertSupportedRuntime passes at the minimum and names the runtime when it is below', () => {
  assert.doesNotThrow(() => assertSupportedRuntime('24.3.0'));
  assert.throws(
    () => assertSupportedRuntime('24.2.0'),
    /requires Node\.js 24\.3\.0 or later; this runtime is 24\.2\.0\. Nothing was written\./,
  );
});

test('package.json, pnpm-workspace.yaml and ci.yml declare the same minimum as the gate', () => {
  const pkg = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8'));
  assert.equal(pkg.engines.node, `>=${MINIMUM_NODE}`);
  const workspace = readFileSync(join(REPO, 'pnpm-workspace.yaml'), 'utf8');
  assert.match(workspace, /^engineStrict: true$/m);
  const ci = readFileSync(join(REPO, '.github', 'workflows', 'ci.yml'), 'utf8');
  assert.ok(ci.includes(`const want = 'v${MINIMUM_NODE}';`), 'the CI assertion must name the minimum');
  assert.ok(ci.includes(`node-version: '${MINIMUM_NODE}'`), 'the CI job must install the minimum');
});
