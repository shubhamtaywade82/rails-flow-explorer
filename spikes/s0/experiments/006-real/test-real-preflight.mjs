// The local preflight record and preflightLocal. Run: node --test test-real-preflight.mjs
// Local commands only: no server, no search call, no network. The evidence directory is a temporary directory this suite removes.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LOCAL_CHECK_NAMES } from './real-boundary.mjs';
import { preflightLocal, preflightRecord } from './preflight-real-base.mjs';

const ROOT_PREFIX = join(tmpdir(), 'rfe-e-real-preflight-tests-');
let root;

before(() => {
  root = mkdtempSync(ROOT_PREFIX);
});
after(() => {
  if (root && root.startsWith(ROOT_PREFIX) && existsSync(root)) rmSync(root, { recursive: true, force: true });
});
const allTrue = () => Object.fromEntries(LOCAL_CHECK_NAMES.map((name) => [name, true]));

describe('the local preflight record: success and failure, with no network', () => {
  test('all checks passing is local_passed, with no server, no search call and no network', () => {
    const record = preflightRecord(allTrue());
    assert.equal(record.result, 'local_passed');
    assert.deepEqual(record.failed, []);
    assert.equal(record.server_started, false);
    assert.equal(record.search_calls_made, 0);
    assert.equal(record.network_used, false);
  });
  test('one failing check is preflight_failed, and the failing name is recorded', () => {
    const record = preflightRecord({ ...allTrue(), bundle_check: false });
    assert.equal(record.result, 'preflight_failed');
    assert.deepEqual(record.failed, ['bundle_check']);
    assert.equal(record.checks.bundle_check, false);
  });
  test('a malformed result is a failure, and its checks are not copied into the record', () => {
    const record = preflightRecord({ base_head_is_sha: true });
    assert.equal(record.result, 'preflight_failed');
    assert.deepEqual(record.failed, ['malformed local check result']);
    assert.equal(record.checks, null);
  });
  test('preflightLocal writes one record into a new directory, and the record on disk is the record returned', () => {
    const evidence = join(root, 'evidence-local');
    const record = preflightLocal({ evidenceDir: evidence });
    assert.equal(record.network_used, false);
    assert.equal(record.server_started, false);
    assert.equal(record.result, record.failed.length === 0 ? 'local_passed' : 'preflight_failed');
    assert.deepEqual(readdirSync(evidence), ['preflight-local-summary.json']);
    assert.deepEqual(JSON.parse(readFileSync(join(evidence, 'preflight-local-summary.json'), 'utf8')), record);
  });
});
