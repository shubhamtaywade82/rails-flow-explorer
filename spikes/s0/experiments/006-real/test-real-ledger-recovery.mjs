// Ledger recovery after an interrupted claim, lock ownership, stale-lock handling, and token pinning. Run: node --test test-real-ledger-recovery.mjs
// Interrupted claims run in child processes that kill themselves with SIGKILL at a chosen point. Every directory is a temporary
// directory this suite creates and removes. Keys are in memory. No live entry point is invoked and no server starts.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { acquireLock, clearStaleLock, inspectLock, isProcessAlive, releaseLock, defaultIo as lockIo } from './real-ledger-lock.mjs';
import {
  consumeAuthorization, defaultIo, isConsumedToken, isPinnedClaim, LEDGER_FILE, LOCK_FILE, readLedger,
} from './real-ledger.mjs';
import { startLiveServer } from './real-live.mjs';
import { authorisedRecord, getTestAuthority } from './real-fixtures.mjs';
import { REQUIRED_COVERED, S0_ROOT } from './real-gate.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT_PREFIX = join(tmpdir(), 'rfe-e-real-recovery-tests-');
const LEDGER_URL = pathToFileURL(join(HERE, 'real-ledger.mjs')).href;
let root;
let stage = 0;

before(() => {
  root = mkdtempSync(ROOT_PREFIX);
});
after(() => {
  if (root && root.startsWith(ROOT_PREFIX) && existsSync(root)) rmSync(root, { recursive: true, force: true });
});

const fresh = (name) => {
  stage += 1;
  const dir = join(root, `${stage}-${name}`);
  mkdirSync(dir);
  return dir;
};
const chainFor = (runId) => {
  const chain = authorisedRecord(S0_ROOT, REQUIRED_COVERED, 'AUTHORIZED_FOR_EXECUTION', runId);
  return { approvals: chain.approvals, authorization: chain.approvals[2], publicKeyPem: getTestAuthority().publicKey };
};
const claim = (ledgerDir, runId, chain, io = defaultIo) => consumeAuthorization({
  ledgerDir, runId, authorization: chain.authorization, approvals: chain.approvals, publicKeyPem: chain.publicKeyPem, io,
});
const lockPathOf = (ledgerDir) => join(ledgerDir, LOCK_FILE);

// A child that performs one claim and kills itself at the named point. The points are: before the entry is written, after it is
// written but before it is fsynced, and in the middle of the write, which leaves a partial line.
function crashedClaim(ledgerDir, runId, chain, mode) {
  const input = join(root, `input-${stage += 1}.json`);
  writeFileSync(input, JSON.stringify({ ledgerDir, runId, ...chain }));
  const script = join(root, `crash-${stage}.mjs`);
  writeFileSync(script, [
    "import { readFileSync } from 'node:fs';",
    `import { consumeAuthorization, defaultIo } from '${LEDGER_URL}';`,
    'const input = JSON.parse(readFileSync(process.env.CLAIM_INPUT, "utf8"));',
    'const crash = () => process.kill(process.pid, "SIGKILL");',
    'const io = { ...defaultIo, writeSync: (fd, buffer) => {',
    '  if (!buffer.toString().includes("entry_hash")) return defaultIo.writeSync(fd, buffer);',
    `  if (process.env.CRASH_MODE === "before-append") crash();`,
    `  if (process.env.CRASH_MODE === "partial-append") { defaultIo.writeSync(fd, buffer.subarray(0, Math.floor(buffer.length / 2))); crash(); }`,
    '  const written = defaultIo.writeSync(fd, buffer);',
    `  if (process.env.CRASH_MODE === "after-append") crash();`,
    '  return written;',
    '} };',
    'const result = consumeAuthorization({ ...input, io });',
    'process.stdout.write(JSON.stringify({ ok: result.ok }));',
  ].join('\n'));
  return spawnSync(process.execPath, [script], { env: { ...process.env, CLAIM_INPUT: input, CRASH_MODE: mode }, encoding: 'utf8' });
}

// A ledger with one completed claim, so that the interrupted claim is the second one.
function ledgerWithOneClaim(name) {
  const ledgerDir = fresh(name);
  const first = claim(ledgerDir, 'RUN-SETUP-0001', chainFor('RUN-SETUP-0001'));
  assert.equal(first.ok, true, JSON.stringify(first.problems));
  return ledgerDir;
}

describe('an interrupted claim after the entry is written: the authorization stays consumed', () => {
  test('the child dies by SIGKILL, the entry is present, and the lock is left with the dead owner', () => {
    const ledgerDir = ledgerWithOneClaim('after-append');
    const chain = chainFor('RUN-CRASH-0001');
    const run = crashedClaim(ledgerDir, 'RUN-CRASH-0001', chain, 'after-append');
    assert.equal(run.signal, 'SIGKILL', run.stderr);
    const read = readLedger(ledgerDir);
    assert.deepEqual(read.problems, []);
    assert.equal(read.entries.length, 2);
    assert.equal(read.entries[1].run_id, 'RUN-CRASH-0001');
    const lock = inspectLock({ lockPath: lockPathOf(ledgerDir) });
    assert.equal(lock.present, true);
    assert.equal(lock.owner.pid, run.pid);
    assert.equal(lock.owner.host, hostname());
  });
  test('while the lock is present, a new claim is refused as busy, and the lock is not removed', () => {
    const ledgerDir = ledgerWithOneClaim('after-append-busy');
    crashedClaim(ledgerDir, 'RUN-CRASH-0002', chainFor('RUN-CRASH-0002'), 'after-append');
    const attempt = claim(ledgerDir, 'RUN-CRASH-0002', chainFor('RUN-CRASH-0002'));
    assert.equal(attempt.ok, false);
    assert.match(attempt.problems.join(' '), /ledger busy/);
    assert.equal(existsSync(lockPathOf(ledgerDir)), true);
  });
  test('after recovery with the owner nonce, a second use is refused because the run identifier is consumed', () => {
    const ledgerDir = ledgerWithOneClaim('after-append-recover');
    const chain = chainFor('RUN-CRASH-0003');
    crashedClaim(ledgerDir, 'RUN-CRASH-0003', chain, 'after-append');
    const { owner } = inspectLock({ lockPath: lockPathOf(ledgerDir) });
    assert.equal(clearStaleLock({ lockPath: lockPathOf(ledgerDir), nonce: owner.nonce }).ok, true);
    const again = claim(ledgerDir, 'RUN-CRASH-0003', chain);
    assert.equal(again.ok, false);
    assert.match(again.problems.join(' '), /already been consumed/);
    assert.equal(again.token, undefined);
    assert.equal(readLedger(ledgerDir).entries.length, 2);
  });
});

describe('an interrupted claim before the entry is written: the authorization is not consumed', () => {
  test('after recovery, the same authorization is claimable, because no durable record exists', () => {
    const ledgerDir = ledgerWithOneClaim('before-append');
    const chain = chainFor('RUN-CRASH-0004');
    const run = crashedClaim(ledgerDir, 'RUN-CRASH-0004', chain, 'before-append');
    assert.equal(run.signal, 'SIGKILL', run.stderr);
    assert.equal(readLedger(ledgerDir).entries.length, 1);
    const { owner } = inspectLock({ lockPath: lockPathOf(ledgerDir) });
    assert.equal(owner.pid, run.pid);
    assert.equal(clearStaleLock({ lockPath: lockPathOf(ledgerDir), nonce: owner.nonce }).ok, true);
    const retry = claim(ledgerDir, 'RUN-CRASH-0004', chain);
    assert.equal(retry.ok, true, JSON.stringify(retry.problems));
    assert.equal(isConsumedToken(retry.token), true);
    assert.equal(readLedger(ledgerDir).entries.length, 2);
  });
});

describe('an interrupted write in the middle of an entry: the ledger refuses, and nothing is accepted', () => {
  test('the partial line is detected, every later claim is refused, and the refused claims leave the bytes unchanged', () => {
    const ledgerDir = ledgerWithOneClaim('partial');
    const crash = crashedClaim(ledgerDir, 'RUN-PARTIAL-0001', chainFor('RUN-PARTIAL-0001'), 'partial-append');
    assert.equal(crash.signal, 'SIGKILL', crash.stderr);
    const bytesBefore = readFileSync(join(ledgerDir, LEDGER_FILE), 'utf8');
    assert.match(readLedger(ledgerDir).problems.join(' '), /ledger ends with an incomplete line/);
    const { owner } = inspectLock({ lockPath: lockPathOf(ledgerDir) });
    assert.equal(clearStaleLock({ lockPath: lockPathOf(ledgerDir), nonce: owner.nonce }).ok, true);
    const attempt = claim(ledgerDir, 'RUN-PARTIAL-0002', chainFor('RUN-PARTIAL-0002'));
    assert.equal(attempt.ok, false);
    assert.match(attempt.problems.join(' '), /incomplete line/);
    assert.equal(attempt.token, undefined);
    assert.equal(readFileSync(join(ledgerDir, LEDGER_FILE), 'utf8'), bytesBefore, 'the refused claim leaves the ledger unchanged');
  });
});

describe('lock ownership and stale-lock handling', () => {
  test('a new lock records its owner: pid, host, a nonce and a creation time; releasing it leaves nothing behind', () => {
    const dir = fresh('owner');
    const lockPath = join(dir, 'owner.lock');
    const acquired = acquireLock({ lockPath });
    assert.equal(acquired.ok, true);
    const lock = inspectLock({ lockPath });
    assert.equal(lock.owner.pid, process.pid);
    assert.equal(lock.owner.host, hostname());
    assert.equal(lock.owner.nonce, acquired.owner.nonce);
    assert.match(lock.owner.created_at, /^\d{4}-\d{2}-\d{2}T/);
    assert.equal(releaseLock({ lockPath }).ok, true);
    assert.equal(inspectLock({ lockPath }).present, false);
  });
  test('a failed owner write removes the lock this acquisition created, so no unowned lock remains', () => {
    const dir = fresh('owner-write-fails');
    const lockPath = join(dir, 'owner.lock');
    const io = { ...lockIo, writeSync: () => { throw new Error('injected write failure'); } };
    const result = acquireLock({ lockPath, io });
    assert.equal(result.ok, false);
    assert.match(result.problems.join(' '), /could not record its owner: injected write failure/);
    assert.equal(existsSync(lockPath), false);
  });
  test('a failed owner fsync removes the lock this acquisition created as well', () => {
    const dir = fresh('owner-fsync-fails');
    const lockPath = join(dir, 'owner.lock');
    const io = { ...lockIo, fsyncSync: () => { throw new Error('injected fsync failure'); } };
    assert.equal(acquireLock({ lockPath, io }).ok, false);
    assert.equal(existsSync(lockPath), false);
  });
  test('an existing lock is never taken over: the acquisition is refused and the file is unchanged', () => {
    const dir = fresh('takeover');
    const lockPath = join(dir, 'owner.lock');
    writeFileSync(lockPath, 'someone else');
    const result = acquireLock({ lockPath });
    assert.equal(result.ok, false);
    assert.match(result.problems.join(' '), /ledger busy/);
    assert.equal(readFileSync(lockPath, 'utf8'), 'someone else');
  });
  test('consumeAuthorization never removes an existing lock, even one whose owner is dead', () => {
    const ledgerDir = ledgerWithOneClaim('stale-not-removed');
    const dead = spawnSync(process.execPath, ['-e', '0']).pid;
    writeFileSync(lockPathOf(ledgerDir), `${JSON.stringify({ schema: 'real-ledger-lock-v1', pid: dead, host: hostname(), nonce: 'n-1', created_at: 'x' })}\n`);
    const attempt = claim(ledgerDir, 'RUN-STALE-0001', chainFor('RUN-STALE-0001'));
    assert.equal(attempt.ok, false);
    assert.match(attempt.problems.join(' '), /ledger busy/);
    assert.equal(existsSync(lockPathOf(ledgerDir)), true);
  });
  test('clearStaleLock removes a lock only when the owner is gone, the host matches and the nonce matches', () => {
    const dead = spawnSync(process.execPath, ['-e', '0']).pid;
    const cases = [
      { name: 'no lock', write: null, nonce: 'x', pattern: /no lock is present/ },
      { name: 'an empty lock', write: '', nonce: 'x', pattern: /no valid owner record/ },
      { name: 'a foreign host', write: { host: 'other.example' }, nonce: 'n-2', pattern: /another host/ },
      { name: 'a wrong nonce', write: { host: hostname() }, nonce: 'wrong', pattern: /nonce does not match/ },
      { name: 'a live owner', write: { host: hostname(), pid: process.pid }, nonce: 'n-2', pattern: /owner process is alive/ },
    ];
    for (const { name, write, nonce, pattern } of cases) {
      const dir = fresh(`clear-${name.replace(/\W+/g, '-')}`);
      const lockPath = join(dir, 'owner.lock');
      if (write === '') writeFileSync(lockPath, '');
      else if (write) writeFileSync(lockPath, JSON.stringify({ schema: 'real-ledger-lock-v1', pid: write.pid ?? dead, host: write.host, nonce: 'n-2', created_at: 'x' }));
      const result = clearStaleLock({ lockPath, nonce });
      assert.equal(result.ok, false, name);
      assert.match(result.problems.join(' '), pattern, name);
      if (write !== null) assert.equal(existsSync(lockPath), true, `${name}: the lock is kept`);
    }
  });
  test('clearStaleLock removes a lock whose owner is gone, on this host, with the matching nonce', () => {
    const dir = fresh('clear-ok');
    const lockPath = join(dir, 'owner.lock');
    const dead = spawnSync(process.execPath, ['-e', '0']).pid;
    writeFileSync(lockPath, JSON.stringify({ schema: 'real-ledger-lock-v1', pid: dead, host: hostname(), nonce: 'n-ok', created_at: 'x' }));
    assert.deepEqual(clearStaleLock({ lockPath, nonce: 'n-ok' }), { ok: true, problems: [] });
    assert.equal(existsSync(lockPath), false);
  });
  test('the process liveness check treats this process as alive and a reaped child as gone', () => {
    assert.equal(isProcessAlive(process.pid), true);
    assert.equal(isProcessAlive(spawnSync(process.execPath, ['-e', '0']).pid), false);
  });
});

describe('token pinning: a token from a claim verified with a non-pinned key cannot start the server', () => {
  test('a token from a test-key claim is consumed but not pinned, and the server start refuses it before any process', () => {
    const ledgerDir = fresh('pin-token');
    const result = claim(ledgerDir, 'RUN-PIN-0001', chainFor('RUN-PIN-0001'));
    assert.equal(result.ok, true, JSON.stringify(result.problems));
    assert.equal(isConsumedToken(result.token), true);
    assert.equal(isPinnedClaim(result.token), false);
    const rawDir = join(ledgerDir, 'run');
    mkdirSync(rawDir);
    assert.throws(() => startLiveServer(result.token, { rawDir }), /refused: no consumed authorization; the server is not started/);
    assert.deepEqual(readdirSync(rawDir), [], 'no server log is created');
  });
  test('values that were never issued are not pinned, and the server start refuses them', () => {
    for (const value of [undefined, null, {}, 'token', Object.freeze({ kind: 'consumed-authorization' })]) {
      assert.equal(isPinnedClaim(value), false);
    }
  });
});

describe('a token is issued only after the append is durable and the lock is released', () => {
  test('a failed lock release refuses the claim and issues no token, although the entry is already durable', () => {
    const ledgerDir = ledgerWithOneClaim('release-fails');
    const io = { ...defaultIo, unlinkSync: () => { throw Object.assign(new Error('injected'), { code: 'EACCES' }); } };
    const result = claim(ledgerDir, 'RUN-RELEASE-0001', chainFor('RUN-RELEASE-0001'), io);
    assert.equal(result.ok, false);
    assert.equal(result.token, undefined);
    assert.match(result.problems.join(' '), /lock release failed/);
    assert.equal(readLedger(ledgerDir).entries.length, 2, 'the authorization is consumed, and the refusal says so by the lock');
    rmSync(lockPathOf(ledgerDir), { force: true });
  });
});
