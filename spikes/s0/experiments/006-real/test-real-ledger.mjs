// Single-use consumption ledger. Run: node --test test-real-ledger.mjs
// Every ledger directory is created under the OS temporary directory and removed by the suite. Keys are in memory. No server
// starts, no network is used, and nothing is written under the repository.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import { approveFreeze } from './real-approval.mjs';
import {
  consumeAuthorization, defaultIo, GENESIS_FILE, isConsumedToken, LEDGER_FILE, LOCK_FILE, readLedger,
} from './real-ledger.mjs';
import { buildFreezeRecord, REQUIRED_COVERED, S0_ROOT } from './real-gate.mjs';
import { getTestAuthority } from './real-fixtures.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT_PREFIX = join(tmpdir(), 'rfe-e-real-ledger-tests-');
let workRoot;
const freshDir = (name) => join(workRoot, name);
const publicKeyPem = () => getTestAuthority().publicKey;

// Fails every fsync except the lock's owner record, so an injected failure reaches the ledger write itself.
function failingFsync() {
  let lastWasLock = false;
  const writeSync = (fd, buffer) => { lastWasLock = buffer.toString().includes('real-ledger-lock-v1'); return defaultIo.writeSync(fd, buffer); };
  const fsyncSync = (fd) => { if (lastWasLock) return defaultIo.fsyncSync(fd); throw new Error('injected fsync failure'); };
  return { ...defaultIo, writeSync, fsyncSync };
}

// An authorization chain for one run, signed by the test authority over the real covered artefacts.
const chainFor = (runId, reference = 'test fixture, not an approval') => {
  const key = getTestAuthority().privateKey;
  let record = buildFreezeRecord({ root: S0_ROOT, paths: REQUIRED_COVERED });
  record = approveFreeze(record, { stage: 'APPROVED_FOR_FREEZE', privateKeyPem: key, approved_by: 'TEST AUTHORITY', approval_reference: reference });
  record = approveFreeze(record, { stage: 'FROZEN', privateKeyPem: key, approved_by: 'TEST AUTHORITY', approval_reference: reference });
  record = approveFreeze(record, { stage: 'AUTHORIZED_FOR_EXECUTION', privateKeyPem: key, approved_by: 'TEST AUTHORITY', approval_reference: reference, run_id: runId });
  return { approvals: record.approvals, authorization: record.approvals[2] };
};

const claim = (ledgerDir, runId, chain, extra = {}) => consumeAuthorization({
  ledgerDir, runId, authorization: chain.authorization, approvals: chain.approvals, publicKeyPem: publicKeyPem(), ...extra,
});

before(() => {
  workRoot = mkdtempSync(ROOT_PREFIX);
});
after(() => {
  // Only the directory this suite created, and only if its name carries our prefix.
  if (workRoot && workRoot.startsWith(ROOT_PREFIX) && existsSync(workRoot)) rmSync(workRoot, { recursive: true, force: true });
});

describe('a single claim', () => {
  test('the first claim succeeds, and it is durable: genesis, one entry, and a verifying chain', () => {
    const dir = freshDir('first');
    const chain = chainFor('RUN-ALPHA-0001');
    const result = claim(dir, 'RUN-ALPHA-0001', chain);
    assert.equal(result.ok, true, JSON.stringify(result.problems));
    assert.equal(isConsumedToken(result.token), true);
    assert.equal(result.token.run_id, 'RUN-ALPHA-0001');
    assert.equal(result.token.seq, 1);
    const read = readLedger(dir);
    assert.deepEqual(read.problems, []);
    assert.equal(read.entries.length, 1);
    assert.equal(existsSync(join(dir, GENESIS_FILE)), true);
    assert.equal(existsSync(join(dir, LOCK_FILE)), false, 'the lock is released');
  });
});

describe('single use', () => {
  test('reusing the same authorization is refused', () => {
    const dir = freshDir('reuse');
    const chain = chainFor('RUN-REUSE-0001');
    assert.equal(claim(dir, 'RUN-REUSE-0001', chain).ok, true);
    const again = claim(dir, 'RUN-REUSE-0001', chain);
    assert.equal(again.ok, false);
    assert.equal(again.token, undefined);
    assert.match(again.problems.join(' '), /run identifier has already been consumed/);
    assert.equal(readLedger(dir).entries.length, 1, 'the refused reuse appends nothing');
  });
  test('a different authorization for the same run identifier is refused: a run identifier is used once', () => {
    const dir = freshDir('same-run');
    assert.equal(claim(dir, 'RUN-SAME-0001', chainFor('RUN-SAME-0001', 'reference one')).ok, true);
    const second = claim(dir, 'RUN-SAME-0001', chainFor('RUN-SAME-0001', 'reference two'));
    assert.equal(second.ok, false);
    assert.match(second.problems.join(' '), /run identifier has already been consumed/);
  });
  test('an authorization for one run is not an authorization for another', () => {
    const dir = freshDir('other-run');
    const chainA = chainFor('RUN-AAA-0001');
    const refused = claim(dir, 'RUN-BBB-0001', chainA);
    assert.equal(refused.ok, false);
    assert.match(refused.problems.join(' '), /bound to a different run identifier/);
    assert.equal(existsSync(join(dir, GENESIS_FILE)), false, 'refused before any ledger file is created');
  });
  test('a second run with its own authorization is claimed, and the ledger links the two entries', () => {
    const dir = freshDir('two-runs');
    assert.equal(claim(dir, 'RUN-ONE-0001', chainFor('RUN-ONE-0001')).ok, true);
    const second = claim(dir, 'RUN-TWO-0001', chainFor('RUN-TWO-0001'));
    assert.equal(second.ok, true, JSON.stringify(second.problems));
    const read = readLedger(dir);
    assert.deepEqual(read.problems, []);
    assert.deepEqual(read.entries.map((e) => e.seq), [1, 2]);
    assert.equal(read.entries[1].prev_hash, read.entries[0].entry_hash);
  });
  test('an interrupted execution stays consumed: nothing resets the ledger, and a retry is refused', () => {
    const dir = freshDir('interrupted');
    const chain = chainFor('RUN-INTR-0001');
    assert.equal(claim(dir, 'RUN-INTR-0001', chain).ok, true);
    // The run is treated as interrupted here: no release, no rollback, nothing else written.
    assert.equal(claim(dir, 'RUN-INTR-0001', chain).ok, false);
    assert.equal(readLedger(dir).entries.length, 1);
  });
});

describe('the authorization is verified inside the claim', () => {
  test('without a verifying key the claim is refused, and no ledger entry is written', () => {
    const dir = freshDir('no-key');
    const result = claim(dir, 'RUN-NOKEY-0001', chainFor('RUN-NOKEY-0001'), { publicKeyPem: null });
    assert.equal(result.ok, false);
    assert.match(result.problems.join(' '), /no authorization key is pinned/);
    assert.equal(existsSync(join(dir, GENESIS_FILE)), false);
  });
  test('an edited approver in the chain is refused as an authorization chain failure', () => {
    const dir = freshDir('edited');
    const chain = chainFor('RUN-EDIT-0001');
    const tampered = { ...chain, approvals: chain.approvals.map((a, i) => (i === 0 ? { ...a, approved_by: 'someone else' } : a)) };
    const result = claim(dir, 'RUN-EDIT-0001', { authorization: tampered.approvals[2], approvals: tampered.approvals });
    assert.equal(result.ok, false);
    assert.match(result.problems.join(' '), /authorization chain: APPROVED_FOR_FREEZE: approval signature does not verify/);
  });
  test('a malformed run identifier, or a non-execution authorization, is refused before any file is touched', () => {
    const dir = freshDir('malformed-input');
    const chain = chainFor('RUN-MAL-0001');
    assert.equal(claim(dir, 'x', chain).ok, false);
    assert.equal(claim(dir, 'RUN-MAL-0001', { authorization: chain.approvals[0], approvals: chain.approvals }).ok, false);
    assert.equal(existsSync(join(dir, GENESIS_FILE)), false);
  });
});

describe('missing, malformed and inconsistent records fail closed', () => {
  const initialised = (name) => {
    const dir = freshDir(name);
    assert.equal(claim(dir, `RUN-${name.toUpperCase()}-1`, chainFor(`RUN-${name.toUpperCase()}-1`)).ok, true);
    return dir;
  };
  test('a missing ledger file, with the genesis record present, is a missing consumption record', () => {
    const dir = initialised('missing-ledger');
    rmSync(join(dir, LEDGER_FILE));
    const result = claim(dir, 'RUN-NEW-0001', chainFor('RUN-NEW-0001'));
    assert.equal(result.ok, false);
    assert.match(result.problems.join(' '), /consumption record missing/);
  });
  test('a ledger file without its genesis record is refused', () => {
    const dir = initialised('missing-genesis');
    rmSync(join(dir, GENESIS_FILE));
    const result = claim(dir, 'RUN-NEW-0002', chainFor('RUN-NEW-0002'));
    assert.equal(result.ok, false);
    assert.match(result.problems.join(' '), /ledger exists without its genesis record/);
  });
  test('a malformed line refuses every later claim, and the file is left unchanged', () => {
    const dir = initialised('malformed');
    const ledger = join(dir, LEDGER_FILE);
    writeFileSync(ledger, `${readFileSync(ledger, 'utf8')}this is not json\n`);
    const before = readFileSync(ledger, 'utf8');
    const result = claim(dir, 'RUN-NEW-0003', chainFor('RUN-NEW-0003'));
    assert.equal(result.ok, false);
    assert.match(result.problems.join(' '), /malformed/);
    assert.equal(readFileSync(ledger, 'utf8'), before);
  });
  test('an edited entry fails its hash', () => {
    const dir = initialised('edited-entry');
    const ledger = join(dir, LEDGER_FILE);
    const entry = JSON.parse(readFileSync(ledger, 'utf8').trim());
    entry.run_id = 'RUN-FORGED-0001';
    writeFileSync(ledger, `${JSON.stringify(entry)}\n`);
    assert.match(readLedger(dir).problems.join(' '), /fails its hash/);
    assert.equal(claim(dir, 'RUN-NEW-0004', chainFor('RUN-NEW-0004')).ok, false);
  });
  test('a broken hash link, from two reordered entries, is refused', () => {
    const dir = freshDir('reordered');
    assert.equal(claim(dir, 'RUN-R-0001', chainFor('RUN-R-0001')).ok, true);
    assert.equal(claim(dir, 'RUN-R-0002', chainFor('RUN-R-0002')).ok, true);
    const ledger = join(dir, LEDGER_FILE);
    const [first, second] = readFileSync(ledger, 'utf8').trim().split('\n');
    writeFileSync(ledger, `${second}\n${first}\n`);
    assert.match(readLedger(dir).problems.join(' '), /sequence|breaks the hash link/);
  });
  test('a truncated final line, which may be a partial write, refuses the ledger', () => {
    const dir = initialised('truncated');
    const ledger = join(dir, LEDGER_FILE);
    writeFileSync(ledger, readFileSync(ledger, 'utf8').slice(0, -10));
    assert.match(readLedger(dir).problems.join(' '), /incomplete line/);
  });
});

describe('locking', () => {
  test('a lock held by another claimant refuses the claim', () => {
    const dir = freshDir('busy');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, LOCK_FILE), 'held');
    const result = claim(dir, 'RUN-BUSY-0001', chainFor('RUN-BUSY-0001'));
    assert.equal(result.ok, false);
    assert.match(result.problems.join(' '), /ledger busy/);
    assert.equal(existsSync(join(dir, GENESIS_FILE)), false);
  });
  test('a lock that cannot be released refuses the claim, and later claims are refused while the lock remains', () => {
    const dir = freshDir('unlock');
    const io = { ...defaultIo, unlinkSync: () => { throw Object.assign(new Error('injected'), { code: 'EACCES' }); } };
    const result = claim(dir, 'RUN-UNLOCK-0001', chainFor('RUN-UNLOCK-0001'), { io });
    assert.equal(result.ok, false);
    assert.match(result.problems.join(' '), /lock release failed/);
    assert.equal(readLedger(dir).entries.length, 1, 'the claim itself is durable');
    const later = claim(dir, 'RUN-UNLOCK-0002', chainFor('RUN-UNLOCK-0002'));
    assert.equal(later.ok, false);
    assert.match(later.problems.join(' '), /ledger busy/);
    rmSync(join(dir, LOCK_FILE));
  });
});

describe('durable writes', () => {
  test('a failed fsync while creating the genesis record refuses the claim and no token is issued', () => {
    const dir = freshDir('fsync-genesis');
    const io = failingFsync();
    const result = claim(dir, 'RUN-FS-0001', chainFor('RUN-FS-0001'), { io });
    assert.equal(result.ok, false);
    assert.equal(result.token, undefined);
    assert.match(result.problems.join(' '), /ledger update failed: injected fsync failure/);
  });
  test('after a failed genesis write, a retry fails closed rather than silently re-initialising', () => {
    const dir = freshDir('fsync-retry');
    const io = failingFsync();
    assert.equal(claim(dir, 'RUN-FR-0001', chainFor('RUN-FR-0001'), { io }).ok, false);
    // The leftover temporary genesis file makes the retry's exclusive create fail. The retry is refused, and the ledger is not
    // silently re-initialised. An operator must inspect and remove the leftover file.
    const retry = claim(dir, 'RUN-FR-0002', chainFor('RUN-FR-0002'));
    assert.equal(retry.ok, false);
    assert.match(retry.problems.join(' '), /ledger update failed/);
    assert.equal(existsSync(join(dir, GENESIS_FILE)), false);
    assert.equal(existsSync(join(dir, LEDGER_FILE)), false);
  });
  test('a failed fsync after an append leaves the attempted authorization consumed, so a retry is refused', () => {
    const dir = freshDir('fsync-append');
    assert.equal(claim(dir, 'RUN-FA-0001', chainFor('RUN-FA-0001')).ok, true);
    const failing = failingFsync();
    const attempt = claim(dir, 'RUN-FA-0002', chainFor('RUN-FA-0002'), { io: failing });
    assert.equal(attempt.ok, false);
    assert.equal(attempt.token, undefined);
    const retry = claim(dir, 'RUN-FA-0002', chainFor('RUN-FA-0002'));
    assert.equal(retry.ok, false);
    assert.match(retry.problems.join(' '), /already been consumed/);
  });
  test('a short write is a failure, not a success', () => {
    const dir = freshDir('short-write');
    assert.equal(claim(dir, 'RUN-SW-0001', chainFor('RUN-SW-0001')).ok, true);
    const io = { ...defaultIo, writeSync: (fd, buffer) => (buffer.toString().includes('entry_hash') ? buffer.length - 1 : defaultIo.writeSync(fd, buffer)) };
    const attempt = claim(dir, 'RUN-SW-0002', chainFor('RUN-SW-0002'), { io });
    assert.equal(attempt.ok, false);
    assert.match(attempt.problems.join(' '), /short write/);
  });
});

describe('concurrent claims of one authorization in separate processes', () => {
  test('exactly one of eight simultaneous claims succeeds', async () => {
    const dir = freshDir('concurrent');
    const chain = chainFor('RUN-CONC-0001');
    const helper = join(workRoot, 'claim-once.mjs');
    const input = join(workRoot, 'claim-input.json');
    writeFileSync(input, JSON.stringify({ ledgerDir: dir, runId: 'RUN-CONC-0001', authorization: chain.authorization, approvals: chain.approvals, publicKeyPem: publicKeyPem() }));
    writeFileSync(helper, [
      "import { readFileSync } from 'node:fs';",
      `import { consumeAuthorization } from '${pathToFileURL(join(HERE, 'real-ledger.mjs')).href}';`,
      "const input = JSON.parse(readFileSync(process.env.CLAIM_INPUT, 'utf8'));",
      'const result = consumeAuthorization(input);',
      "process.stdout.write(JSON.stringify({ ok: result.ok, problems: result.problems ?? [] }));",
    ].join('\n'));
    const runOne = () => new Promise((done, fail) => {
      const child = spawn(process.execPath, [helper], { env: { ...process.env, CLAIM_INPUT: input }, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      child.stdout.on('data', (chunk) => { out += chunk; });
      child.on('error', fail);
      child.on('close', () => { try { done(JSON.parse(out)); } catch (err) { fail(err); } });
    });
    const results = await Promise.all(Array.from({ length: 8 }, runOne));
    assert.equal(results.filter((r) => r.ok).length, 1, JSON.stringify(results));
    assert.equal(readLedger(dir).entries.length, 1);
  });
});

describe('the claim path touches the ledger only through the verified chain', () => {
  test('the ledger module is pure of network and server code', () => {
    const source = readFileSync(join(HERE, 'real-ledger.mjs'), 'utf8');
    assert.equal(/child_process|spawn\(|https?:|net\.|dgram/.test(source), false);
  });
});
