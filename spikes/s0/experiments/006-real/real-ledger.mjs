// Single-use consumption of an execution authorisation. The consumption ledger lives outside the repository.
//
// Guarantees, on a local POSIX filesystem:
//   - At most one claim per run identifier and per authorisation digest, ever recorded in this ledger directory.
//   - The claim is appended and fsynced, and the lock is released, before consumeAuthorization returns a token. A failure at any
//     step returns a refusal and no token. The caller must not start a server.
//   - Every refusal decided before the ledger directory is created touches no file. Input is copied to plain JSON and the claim time
//     is read once, so an accessor, a cycle, an undefined field or a clock that throws is a refusal, not an exception. A refusal after
//     the directory is created leaves at most an empty directory, and it never leaves a claim.
//   - Concurrent claims are serialised by an exclusive lock file. The lock records its owner, and nothing removes it automatically
//     (real-ledger-lock.mjs).
//   - The ledger is hash-linked: each entry carries the hash of its predecessor and its own hash. A missing, malformed,
//     reordered, truncated or edited entry makes the whole ledger refuse, and nothing is appended to a ledger that fails.
//   - A ledger whose genesis record is present but whose entries file is absent is refused as a missing consumption record.
//   - A claim is never undone. A failure after the durable append leaves the authorisation consumed.
//   - A token records whether its claim was verified against the pinned key. startLiveServer accepts only such a token.
//
// Not guaranteed. An operator who can delete or restore the whole ledger directory, including the genesis record, can roll the
// ledger back, and this module cannot detect it. That includes an administrator with write access to the ledger directory. A
// crash while the lock is held leaves a lock that refuses every later claim until an operator clears it. A rollback-proof
// guarantee needs an external monotonic store, which is outside this revision.
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { stableStringify } from './real-canon.mjs';
import { EXECUTION_STAGE, isDigest, isRunId } from './real-approval.mjs';
import { chainProblems, isPinnedKey } from './real-gate.mjs';
import { acquireLock, defaultIo, releaseLock } from './real-ledger-lock.mjs';

export { defaultIo };
export const LEDGER_FILE = 'ledger.jsonl';
export const LOCK_FILE = 'ledger.lock';
export const GENESIS_FILE = 'genesis.json';
export const GENESIS = Object.freeze({ schema: 'real-consumption-ledger-genesis-v1', purpose: 'E-REAL single-use execution authorisations' });

const digest = (value) => createHash('sha256').update(stableStringify(value)).digest('hex');
export const GENESIS_HASH = digest(GENESIS);
export const authorizationDigest = (authorization) => digest(authorization);
export const approvalChainDigest = (approvals) => digest(approvals);
const entryHash = (entry) => {
  const body = { ...entry };
  delete body.entry_hash;
  return digest(body);
};

const refuse = (problems) => ({ ok: false, problems });

// Tokens are issued only by a successful claim. Each records whether its verifying key was the pinned key.
const issued = new WeakMap();
export const isConsumedToken = (token) => issued.has(token);
export const isPinnedClaim = (token) => issued.get(token)?.pinned === true;

function parseEntry(line, index, prev) {
  let entry;
  try {
    entry = JSON.parse(line);
  } catch {
    return { problem: `ledger line ${index + 1} is malformed` };
  }
  const label = `ledger line ${index + 1}`;
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return { problem: `${label} is not an object` };
  if (entry.seq !== index + 1) return { problem: `${label} has sequence ${String(entry.seq)}` };
  if (entry.prev_hash !== prev) return { problem: `${label} breaks the hash link` };
  if (entryHash(entry) !== entry.entry_hash) return { problem: `${label} fails its hash` };
  if (!isRunId(entry.run_id) || !isDigest(entry.authorization_digest) || !isDigest(entry.approval_chain_digest)) {
    return { problem: `${label} has malformed fields` };
  }
  if (typeof entry.claimed_at !== 'string') return { problem: `${label} has no claim time` };
  return { entry };
}

// The genesis record: a problem string when it is unreadable or differs from GENESIS, otherwise null.
function genesisProblem(ledgerDir, io) {
  let genesis;
  try {
    genesis = JSON.parse(io.readFileSync(join(ledgerDir, GENESIS_FILE), 'utf8'));
  } catch {
    return 'genesis record is malformed';
  }
  return stableStringify(genesis) === stableStringify(GENESIS) ? null : 'genesis record does not match';
}

// The ledger file's text, read whole. Returns { text } or { problem }.
function readLedgerText(ledgerDir, io) {
  const ledgerPath = join(ledgerDir, LEDGER_FILE);
  if (!io.existsSync(ledgerPath)) return { problem: 'consumption record missing: genesis is present but the ledger is absent' };
  try {
    return { text: io.readFileSync(ledgerPath, 'utf8') };
  } catch {
    return { problem: 'ledger cannot be read' };
  }
}

// Verifies the whole text: complete lines, each one parsed, in sequence and hash-linked. Returns { entries, head } or { problem }.
function verifyText(text) {
  if (text !== '' && !text.endsWith('\n')) return { problem: 'ledger ends with an incomplete line' };
  const lines = text === '' ? [] : text.slice(0, -1).split('\n');
  const entries = [];
  let prev = GENESIS_HASH;
  for (let i = 0; i < lines.length; i += 1) {
    const parsed = parseEntry(lines[i], i, prev);
    if (parsed.problem) return { problem: parsed.problem };
    entries.push(parsed.entry);
    prev = parsed.entry.entry_hash;
  }
  return { entries, head: prev };
}

// Reads and verifies the whole ledger. Returns { problems, entries, head, initialized }.
export function readLedger(ledgerDir, io = defaultIo) {
  const base = { problems: [], entries: [], head: GENESIS_HASH, initialized: false };
  if (!io.existsSync(join(ledgerDir, GENESIS_FILE))) {
    return io.existsSync(join(ledgerDir, LEDGER_FILE)) ? { ...base, problems: ['ledger exists without its genesis record'] } : base;
  }
  const initialised = { ...base, initialized: true };
  const genesis = genesisProblem(ledgerDir, io);
  if (genesis) return { ...initialised, problems: [genesis] };
  const read = readLedgerText(ledgerDir, io);
  if (read.problem) return { ...initialised, problems: [read.problem] };
  const verified = verifyText(read.text);
  if (verified.problem) return { ...initialised, problems: [verified.problem] };
  return { problems: [], entries: verified.entries, head: verified.head, initialized: true };
}

// A durable write: create or append, write everything, fsync, close. A short write is a failure.
function writeDurably(path, text, io, flags) {
  const fd = io.openSync(path, flags, 0o600);
  try {
    const buffer = Buffer.from(text, 'utf8');
    if (io.writeSync(fd, buffer) !== buffer.length) throw new Error('short write');
    io.fsyncSync(fd);
  } finally {
    io.closeSync(fd);
  }
}

function syncDirectory(dir, io) {
  const fd = io.openSync(dir, 'r');
  try {
    io.fsyncSync(fd);
  } finally {
    io.closeSync(fd);
  }
}

// Creates the genesis record and an empty ledger, both durable. Runs only under the lock.
function initialise(ledgerDir, io) {
  const genesisPath = join(ledgerDir, GENESIS_FILE);
  const temp = `${genesisPath}.tmp`;
  writeDurably(temp, `${JSON.stringify(GENESIS)}\n`, io, 'wx');
  io.renameSync(temp, genesisPath);
  syncDirectory(ledgerDir, io);
  writeDurably(join(ledgerDir, LEDGER_FILE), '', io, 'wx');
  syncDirectory(ledgerDir, io);
}

// Appends one claim. Runs only under the lock, after the ledger has been verified. The token is returned here but not issued:
// consumeAuthorization issues it only after the lock is released.
function appendClaim({ ledgerDir, runId, prepared, io }) {
  const read = readLedger(ledgerDir, io);
  if (read.problems.length) return refuse(read.problems);
  if (!read.initialized) initialise(ledgerDir, io);
  const { entries, head } = read.initialized ? read : { entries: [], head: GENESIS_HASH };
  if (entries.some((entry) => entry.run_id === runId)) return refuse(['this run identifier has already been consumed']);
  if (entries.some((entry) => entry.authorization_digest === prepared.authDigest)) return refuse(['this authorisation has already been consumed']);
  const body = {
    seq: entries.length + 1,
    prev_hash: head,
    run_id: runId,
    authorization_digest: prepared.authDigest,
    approval_chain_digest: prepared.chainDigest,
    claimed_at: prepared.claimedAt,
  };
  const entry = { ...body, entry_hash: entryHash(body) };
  writeDurably(join(ledgerDir, LEDGER_FILE), `${JSON.stringify(entry)}\n`, io, 'a');
  const token = Object.freeze({ kind: 'consumed-authorization', run_id: runId, seq: entry.seq, entry_hash: entry.entry_hash });
  return { ok: true, token, record: entry };
}

// Refusals that need no file: the run identifier, the authorisation's shape and binding, and the chain verified with the key.
function claimInputProblems({ runId, authorization, approvals, publicKeyPem }) {
  if (!isRunId(runId)) return ['run identifier is malformed'];
  if (!authorization || typeof authorization !== 'object' || authorization.stage !== EXECUTION_STAGE) {
    return ['authorization is not an execution authorization'];
  }
  if (authorization.run_id !== runId) return ['authorization is bound to a different run identifier'];
  if (!Array.isArray(approvals)) return ['approval chain is missing'];
  // The claim verifies the complete chain itself, against the key it is given. The caller's word is not enough.
  const verified = chainProblems({ freeze: { approvals, covered_digest: authorization.covered_digest, status: EXECUTION_STAGE }, publicKeyPem });
  if (verified.problems.length) return verified.problems.map((problem) => `authorization chain: ${problem}`);
  if (!verified.authorization || stableStringify(verified.authorization) !== stableStringify(authorization)) {
    return ['the authorization is not the verified execution approval of this chain'];
  }
  return [];
}

// Takes the lock, appends the claim, and releases the lock. A release failure refuses the claim, even after a durable append.
function claimUnderLock({ ledgerDir, runId, prepared, io }) {
  const lockPath = join(ledgerDir, LOCK_FILE);
  const acquired = acquireLock({ lockPath, now: () => prepared.claimedAt, io });
  if (!acquired.ok) return refuse(acquired.problems);
  let result;
  try {
    result = appendClaim({ ledgerDir, runId, prepared, io });
  } catch (err) {
    result = refuse([`ledger update failed: ${err.message}`]);
  }
  const released = releaseLock({ lockPath, io });
  return released.ok ? result : refuse(released.problems);
}

const errorText = (err) => (err instanceof Error ? err.message : 'a non-error value');
// A plain JSON copy. Accessors, cycles, undefined, symbols and non-plain prototypes throw here, before validation reads the caller's
// objects, so the checks and both digests see the same fixed values. Only objects and arrays are copied; anything else reaches the
// shape checks unchanged.
const copyIfObject = (value) => (value !== null && typeof value === 'object' ? JSON.parse(stableStringify(value)) : value);
const copyIfArray = (value) => (Array.isArray(value) ? JSON.parse(stableStringify(value)) : value);

// The claim time, read once before any file is touched. A clock that throws, or returns anything but a non-blank string, refuses.
function claimTime(now) {
  let stamp;
  try {
    stamp = now();
  } catch (err) {
    return { problems: [`clock raised: ${errorText(err)}`] };
  }
  const valid = typeof stamp === 'string' && stamp.trim() !== '';
  return valid ? { problems: [], stamp } : { problems: ['clock returned a value that is not a timestamp string'] };
}

// Decides every refusal that needs no file, and returns { problems, prepared }. It never throws. An input outside the JSON domain
// and an unexpected exception during validation are both refusals, with distinct reasons.
function prepareClaim({ runId, authorization, approvals, publicKeyPem, now }) {
  const time = claimTime(now);
  if (time.problems.length) return { problems: time.problems };
  let inputs;
  try {
    inputs = { authorization: copyIfObject(authorization), approvals: copyIfArray(approvals) };
  } catch (err) {
    return { problems: [`input is outside the JSON domain: ${errorText(err)}`] };
  }
  try {
    const problems = claimInputProblems({ runId, ...inputs, publicKeyPem });
    if (problems.length) return { problems };
    const prepared = {
      claimedAt: time.stamp,
      authDigest: authorizationDigest(inputs.authorization),
      chainDigest: approvalChainDigest(inputs.approvals),
    };
    return { problems: [], prepared };
  } catch (err) {
    return { problems: [`unexpected validation error: ${errorText(err)}`] };
  }
}

// Claims the execution authorisation for runId. authorization is the signed AUTHORIZED_FOR_EXECUTION approval object, and
// approvals is the complete approval chain. Returns { ok: true, token } only after the claim is durable and the lock is released. A refusal decided before the
// directory is created touches no file; a later refusal never leaves a claim behind.
export function consumeAuthorization({ ledgerDir, runId, authorization, approvals, publicKeyPem, io = defaultIo, now = () => new Date().toISOString() }) {
  const decided = prepareClaim({ runId, authorization, approvals, publicKeyPem, now });
  if (decided.problems.length) return refuse(decided.problems);
  try {
    io.mkdirSync(ledgerDir, { recursive: true, mode: 0o700 });
  } catch (err) {
    return refuse([`ledger directory cannot be created: ${err.code ?? err.message}`]);
  }
  const result = claimUnderLock({ ledgerDir, runId, prepared: decided.prepared, io });
  if (result.ok) issued.set(result.token, { pinned: isPinnedKey(publicKeyPem) });
  return result;
}
