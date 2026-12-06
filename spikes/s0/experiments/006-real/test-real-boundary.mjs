// Boundary validation, the step runner, the trust boundary at runtime, and the preflight record. Run: node --test test-real-boundary.mjs
// Every directory is a temporary directory this suite creates and removes. Keys are in memory. No live entry point is invoked,
// no server starts, and no network is used.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkArtifacts, checkClaim, checkGate, checkLocalShape, checkParse, checkPathList, failedChecks, LOCAL_CHECK_NAMES, refusal, runStep,
} from './real-boundary.mjs';
import { parseLiveArgs } from './real-live.mjs';
import { consumeAuthorization } from './real-ledger.mjs';
import * as scoreCore from './real-score-core.mjs';
import * as liveModule from './real-live.mjs';
import { scoreRawDir } from './run-score-real.mjs';
import { scoreWithTestAuthority } from './real-test-seam.mjs';
import { isPinnedKey, REQUIRED_COVERED, S0_ROOT } from './real-gate.mjs';
import { EXPLICIT_NAMES, INHERITED_NAMES, LIVE_ENV_NAMES } from './real-environment.mjs';
import { authorisedRecord, getTestAuthority } from './real-fixtures.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT_PREFIX = join(tmpdir(), 'rfe-e-real-boundary-tests-');
const RUN = 'RUN-BOUNDARY-01';
const RAW = resolve(S0_ROOT, 'captures', 'raw', 'RUN-BOUNDARY-UNUSED');
const ABSENT = join(HERE, 'absent-freeze-boundary-tests.json');   // never created
const testKey = () => getTestAuthority().publicKey;
let root;

before(() => {
  root = mkdtempSync(ROOT_PREFIX);
});
after(() => {
  if (root && root.startsWith(ROOT_PREFIX) && existsSync(root)) rmSync(root, { recursive: true, force: true });
});
const fresh = (name) => {
  const dir = join(root, name);
  mkdirSync(dir);
  return dir;
};
const allTrue = () => Object.fromEntries(LOCAL_CHECK_NAMES.map((name) => [name, true]));

describe('gate result validation: each malformed category is refused', () => {
  let approvals;
  before(() => {
    approvals = authorisedRecord(S0_ROOT, REQUIRED_COVERED, 'AUTHORIZED_FOR_EXECUTION', RUN).approvals;
  });
  const valid = () => ({ problems: [], authorization: approvals[2], approvals });
  const refuses = (value, runId = RUN) => assert.ok(checkGate(value, runId).length > 0, `accepted: ${JSON.stringify(value)?.slice(0, 80)}`);

  test('null, undefined, arrays, strings and numbers are not gate results', () => {
    for (const value of [null, undefined, [], 'gate', 42]) refuses(value);
  });
  test('an object with no prototype is not a plain gate result', () => {
    const bare = Object.assign(Object.create(null), valid());
    refuses(bare);
  });
  test('an unexpected extra field or a missing field is refused', () => {
    refuses({ ...valid(), extra: true });
    const missing = { ...valid() };
    delete missing.approvals;
    refuses(missing);
  });
  test('a non-array problem collection, or a malformed problem entry, is refused', () => {
    refuses({ ...valid(), problems: 'no list' });
    refuses({ ...valid(), problems: [5] });
    refuses({ problems: [''], authorization: null, approvals: null });
    refuses({ problems: [' '], authorization: null, approvals: null });
  });
  test('an empty problem list with no authorization is refused, and a refusal that carries an authorization is refused', () => {
    refuses({ ...valid(), authorization: null });
    refuses({ problems: ['x'], authorization: approvals[2], approvals: null });
  });
  test('an authorization of the wrong stage, or bound to another run, is refused', () => {
    refuses({ ...valid(), authorization: { ...approvals[2], stage: 'FROZEN' } });
    refuses(valid(), 'RUN-OTHER-0001');
  });
  test('an authorization that is not an element of the approval chain it claims to come from is refused', () => {
    refuses({ ...valid(), approvals: approvals.map((approval) => ({ ...approval })) });
  });
  test('a refusal with null authorization and null approvals is accepted as a refusal shape; a valid authorization is accepted', () => {
    assert.deepEqual(checkGate({ problems: ['freeze record missing'], authorization: null, approvals: null }, RUN), []);
    assert.deepEqual(checkGate(valid(), RUN), []);
  });
});

describe('runStep refuses at the step, before any later step runs', () => {
  test('an exception from the boundary is a refusal with the step stop and its message', () => {
    const step = runStep('gate_refused', () => { throw new Error('boom'); }, () => []);
    assert.equal(step.stop, 'gate_refused');
    assert.match(step.problems[0], /boom/);
    assert.equal('value' in step, false);
  });
  test('a non-error throw is still a refusal', () => {
    const step = runStep('identity_refused', () => { throw 'a string'; }, () => []);
    assert.equal(step.stop, 'identity_refused');
    assert.match(step.problems[0], /non-error value/);
  });
  test('an undefined result that fails its validator is a refusal', () => {
    assert.equal(runStep('gate_refused', () => undefined, (result) => checkGate(result, RUN)).stop, 'gate_refused');
  });
  test('a validator that throws is a refusal, never a pass', () => {
    const step = runStep('preflight_failed', () => ({}), () => { throw new Error('validator'); });
    assert.equal(step.stop, 'preflight_failed');
    assert.match(step.problems[0], /could not be validated/);
  });
  test('a validator that does not return a list of problem strings is a refusal', () => {
    assert.equal(runStep('arguments', () => 1, () => null).stop, 'arguments');
    assert.equal(runStep('arguments', () => 1, () => ['']).stop, 'arguments');
  });
  test('a validator that returns problems refuses with exactly those problems', () => {
    const step = runStep('arguments', () => 'x', () => ['not a path list']);
    assert.deepEqual(step.problems, ['not a path list']);
  });
  test('a valid value is returned, and no stop is set', () => {
    const step = runStep('arguments', () => [], checkPathList);
    assert.deepEqual(step.value, []);
    assert.equal('stop' in step, false);
  });
  test('a refusal status has the stop, the reasons, zero calls, and the refused flag', () => {
    const status = refusal('preflight_failed', ['local check failed: bundle_check']);
    assert.equal(status.stop, 'preflight_failed');
    assert.equal(status.stop_detail, 'local check failed: bundle_check');
    assert.equal(status.calls_made, 0);
    assert.equal(status.refused, true);
  });
});

describe('the other validators refuse malformed shapes', () => {
  test('argument results: a refusal needs a reason and no options; a success carries exactly the four options', () => {
    assert.ok(checkParse(null).length > 0);
    assert.ok(checkParse({ ok: 'yes', errors: [], options: null }).length > 0);
    assert.ok(checkParse({ ok: false, errors: [], options: null }).length > 0);
    assert.ok(checkParse({ ok: true, errors: ['x'], options: null }).length > 0);
    assert.ok(checkParse({ ok: true, errors: [], options: { run: true, runId: RUN, rawDir: RAW } }).length > 0);
    assert.ok(checkParse({ ok: true, errors: [], options: { run: true, runId: 'x', rawDir: RAW, ledgerDir: RAW } }).length > 0);
    assert.ok(checkParse({ ok: true, errors: [], options: { run: true, runId: RUN, rawDir: 'relative', ledgerDir: RAW } }).length > 0);
    assert.ok(checkParse({ ok: true, errors: [], options: { run: true, runId: RUN, rawDir: 7, ledgerDir: RAW } }).length > 0);
  });
  test('a real parse result is accepted, and a real refusal is accepted as a refusal', () => {
    assert.deepEqual(checkParse(parseLiveArgs(['--run', '--run-id', RUN, '--raw', RAW, '--ledger', join(tmpdir(), 'l')])), []);
    assert.deepEqual(checkParse(parseLiveArgs(['--run'])), []);
  });
  test('path results: a non-list, or a list with a non-string, is malformed; a list of reasons is a refusal', () => {
    assert.match(checkPathList(null)[0], /not a list of problems/);
    assert.match(checkPathList([1])[0], /not a list of problems/);
    assert.deepEqual(checkPathList(['the run directory already exists']), ['the run directory already exists']);
    assert.deepEqual(checkPathList([]), []);
  });
  test('identity results: unexpected fields, a malformed list, or no artefacts with no problem are refused', () => {
    assert.ok(checkArtifacts({ problems: [], matrix: {}, groundTruth: {} }).length > 0);
    assert.ok(checkArtifacts({ problems: 'x', matrix: {}, groundTruth: {}, oracle: {} }).length > 0);
    assert.ok(checkArtifacts({ problems: [], matrix: null, groundTruth: {}, oracle: {} }).length > 0);
    assert.deepEqual(checkArtifacts({ problems: ['identity'], matrix: null, groundTruth: null, oracle: null }), []);
    assert.deepEqual(checkArtifacts({ problems: [], matrix: {}, groundTruth: {}, oracle: {} }), []);
  });
  test('local check results: every named check, as a boolean, and no other field', () => {
    assert.ok(checkLocalShape(null).length > 0);
    const missing = allTrue();
    delete missing.bundle_check;
    assert.ok(checkLocalShape(missing).length > 0);
    assert.ok(checkLocalShape({ ...allTrue(), extra: true }).length > 0);
    assert.ok(checkLocalShape({ ...allTrue(), bundle_check: 'yes' }).length > 0);
    assert.deepEqual(checkLocalShape(allTrue()), []);
    assert.deepEqual(failedChecks({ ...allTrue(), bundle_check: false, rg_14_1_0: false }), ['bundle_check', 'rg_14_1_0']);
  });
  test('the local check names are exactly the names localChecks returns, in its order', () => {
    const source = readFileSync(join(HERE, 'real-local-checks.mjs'), 'utf8');
    const block = source.slice(source.indexOf('export function localChecks()'), source.indexOf('// Network-dependent.'));
    const names = [...block.matchAll(/^ {4}([a-z0-9_]+):/gm)].map((match) => match[1]);
    assert.deepEqual(names, [...LOCAL_CHECK_NAMES]);
  });
  test('a claim result must be a decision: an issued token on success, and a reason on refusal', () => {
    assert.ok(checkClaim(null).length > 0);
    assert.ok(checkClaim({ ok: 'yes' }).length > 0);
    assert.ok(checkClaim({ ok: true, token: Object.freeze({ kind: 'consumed-authorization' }), record: {} }).length > 0);
    assert.ok(checkClaim({ ok: false, problems: [] }).length > 0);
    assert.ok(checkClaim({ ok: false, problems: ['x'], token: undefined }).length > 0);
    assert.deepEqual(checkClaim({ ok: false, problems: ['ledger busy'] }), []);
  });
  test('a real successful claim is accepted; the token it returns is the only accepted token', () => {
    const chain = authorisedRecord(S0_ROOT, REQUIRED_COVERED, 'AUTHORIZED_FOR_EXECUTION', RUN);
    const result = consumeAuthorization({
      ledgerDir: fresh('claim-ledger'), runId: RUN, authorization: chain.approvals[2], approvals: chain.approvals, publicKeyPem: testKey(),
    });
    assert.equal(result.ok, true, JSON.stringify(result.problems));
    assert.deepEqual(checkClaim(result), []);
    assert.ok(checkClaim({ ok: true, token: { ...result.token }, record: result.record }).length > 0);
  });
});

describe('the trust boundary at runtime: no caller-supplied key or result yields a trusted verdict', () => {
  let freezePath;
  before(() => {
    freezePath = join(root, 'frozen-under-test-key.json');
    writeFileSync(freezePath, `${JSON.stringify(authorisedRecord(S0_ROOT, undefined, 'FROZEN'), null, 2)}\n`);
  });

  test('the production scorer refuses a FROZEN record signed by the test key: untrusted, NOT_AUTHORISED', () => {
    const out = scoreRawDir({ rawDir: fresh('prod-scorer'), freezePath });
    assert.equal(out.trusted, false);
    assert.equal(out.status, 'NOT_AUTHORISED');
    assert.ok(out.boundary.problems.some((problem) => problem.includes('no authorization key is pinned')));
  });
  test('extra arguments to the production scorer are ignored: a test key and a fabricated freeze result change nothing', () => {
    const out = scoreRawDir({
      rawDir: fresh('prod-extra'), freezePath: ABSENT, publicKeyPem: testKey(), freezeLoad: { ok: true, freeze: authorisedRecord(S0_ROOT, undefined, 'FROZEN') },
    });
    assert.equal(out.trusted, false);
    assert.ok(out.boundary.problems.includes('freeze record missing: no approved freeze exists'));
  });
  test('the evaluator with the test key is untrusted for the key alone, even when the freeze verifies', () => {
    const out = scoreCore.evaluateRawDir({ rawDir: fresh('eval-test-key'), root: S0_ROOT, freezeLoad: { ok: true, freeze: authorisedRecord(S0_ROOT, undefined, 'FROZEN') }, publicKeyPem: testKey() });
    assert.equal(out.trusted, false);
    assert.equal(out.reason, 'authorization_required');
    assert.deepEqual(out.boundary.problems, ['the verifying key is not the pinned authorization key; nothing scored here is trusted']);
  });
  test('a fabricated freeze result with a null key is untrusted, whatever it claims', () => {
    const fabricated = { ok: true, freeze: { schema: 'real-freeze-v2', status: 'FROZEN', covered: {}, covered_digest: '0'.repeat(64), approvals: [] } };
    const out = scoreCore.evaluateRawDir({ rawDir: fresh('fabricated'), root: S0_ROOT, freezeLoad: fabricated, publicKeyPem: null });
    assert.equal(out.trusted, false);
    assert.ok(out.boundary.problems.length > 0);
  });
  test('malformed freeze load results are refused as problems, never thrown and never trusted', () => {
    [undefined, null, { ok: 'yes' }, { ok: false, problems: 'x' }].forEach((freezeLoad, index) => {
      const out = scoreCore.evaluateRawDir({ rawDir: fresh(`malformed-${index}`), root: S0_ROOT, freezeLoad, publicKeyPem: null });
      assert.equal(out.trusted, false);
      assert.ok(out.boundary.problems.some((problem) => /freeze load/.test(problem)), JSON.stringify(out.boundary.problems));
    });
  });
  test('the test seam with the test key is never trusted', () => {
    const out = scoreWithTestAuthority({ rawDir: fresh('seam'), freezeLoad: { ok: true, freeze: authorisedRecord(S0_ROOT, undefined, 'FROZEN') }, publicKeyPem: testKey(), root: S0_ROOT });
    assert.equal(out.trusted, false);
  });
  test('the pin predicate accepts only the pinned key, and the pin is null in this revision', () => {
    assert.equal(isPinnedKey(testKey()), false);
    assert.equal(isPinnedKey(null), false);
    assert.equal(isPinnedKey(undefined), false);
    assert.equal(isPinnedKey(''), false);
  });
  test('the scoring core exports only the evaluator and its two readers', () => {
    assert.deepEqual(Object.keys(scoreCore).sort(), ['evaluateRawDir', 'loadRawDir', 'loadScoringArtifacts']);
  });
  test('the live module exports only the entry point, the parser, the path check, the identity loader and the server start', () => {
    assert.deepEqual(Object.keys(liveModule).sort(), ['executeLive', 'loadVerifiedArtifacts', 'parseLiveArgs', 'startLiveServer', 'validateLivePaths']);
  });
});

describe('import discipline of the production modules, checked by static reading', () => {
  const testOnly = new Set(['real-fixtures.mjs', 'real-test-seam.mjs', 'fake-real-server.mjs']);
  const production = readdirSync(HERE).filter((file) => file.endsWith('.mjs') && !file.startsWith('test-') && !testOnly.has(file));
  const importersOf = (module) => production.filter((file) => readFileSync(join(HERE, file), 'utf8').includes(`from './${module}'`));

  test('only the production scorer imports the scoring core', () => {
    assert.deepEqual(importersOf('real-score-core.mjs'), ['run-score-real.mjs']);
  });
  test('the production scorer passes the pinned key, once, and no other key', () => {
    const source = readFileSync(join(HERE, 'run-score-real.mjs'), 'utf8');
    assert.equal(source.match(/publicKeyPem:/g).length, 1);
    assert.match(source, /publicKeyPem: AUTHORIZATION_PUBLIC_KEY_PEM/);
  });
  test('only the ledger imports the lock module', () => {
    assert.deepEqual(importersOf('real-ledger-lock.mjs'), ['real-ledger.mjs']);
  });
});

describe('the environment allowlist matches its documented inventory', () => {
  test('the inherited and explicit names are exactly these', () => {
    assert.deepEqual([...INHERITED_NAMES].sort(), ['HOME', 'LANG', 'LC_ALL', 'TMPDIR']);
    assert.deepEqual([...EXPLICIT_NAMES].sort(), ['BUNDLE_FROZEN', 'BUNDLE_PATH', 'PATH', 'RAILS_AI_CONTEXT_BOOT_TIMEOUT']);
    assert.deepEqual([...LIVE_ENV_NAMES].sort(), [...INHERITED_NAMES, ...EXPLICIT_NAMES].sort());
  });
  test('no allowlisted name looks like a credential or a connection string', () => {
    for (const name of LIVE_ENV_NAMES) assert.doesNotMatch(name, /KEY|TOKEN|PASSWORD|SECRET|URL|CREDENTIAL/, name);
  });
});
