// The ledger lock. An exclusive create serialises claims, and the lock records its owner so that an operator can tell a live lock
// from a stale one. Nothing removes a lock automatically. A claim removes only a lock that its own acquisition created, and only
// when that acquisition could not record its owner. clearStaleLock is an operator action. It removes a lock only when the nonce
// matches, the owner ran on this host, and the owner process no longer exists. A reused pid looks alive, so it is never cleared.
import { randomUUID } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeSync } from 'node:fs';
import { hostname } from 'node:os';

const LOCK_SCHEMA = 'real-ledger-lock-v1';
const BUSY = 'ledger busy: a claim is in progress, or an earlier lock was not released; inspect it with inspectLock; it is never removed automatically';

export const defaultIo = Object.freeze({ closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeSync });
const failure = (problem) => ({ ok: false, problems: [problem] });

// The process exists, or it exists but belongs to another user (EPERM). Signal 0 sends nothing.
export function isProcessAlive(pid) {
  if (pid === process.pid) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

const isOwnerRecord = (value) => value !== null && typeof value === 'object' && value.schema === LOCK_SCHEMA
  && Number.isInteger(value.pid) && value.pid > 0 && typeof value.host === 'string' && typeof value.nonce === 'string';

// Writes the owner record to an open descriptor and makes it durable. Throws on any failure.
function writeOwner(fd, owner, io) {
  const buffer = Buffer.from(`${JSON.stringify(owner)}\n`, 'utf8');
  if (io.writeSync(fd, buffer) !== buffer.length) throw new Error('short write');
  io.fsyncSync(fd);
}

function closeQuietly(fd, io) {
  try {
    io.closeSync(fd);
  } catch {
    // Already closed. Nothing else to release.
  }
}

function removeQuietly(lockPath, io) {
  try {
    io.unlinkSync(lockPath);
  } catch {
    // Left in place for the operator. Claims stay refused until it is cleared.
  }
}

// The owner record, built before any file is created. The clock is read here, once, and its value is validated: a clock that throws,
// or returns anything but a non-blank string, refuses before the lock file exists.
function ownerRecord(now) {
  let createdAt;
  try {
    createdAt = now();
  } catch (err) {
    return { problem: `ledger lock clock raised: ${err instanceof Error ? err.message : 'a non-error value'}` };
  }
  if (typeof createdAt !== 'string' || createdAt.trim() === '') {
    return { problem: 'ledger lock clock returned a value that is not a timestamp string' };
  }
  return { owner: { schema: LOCK_SCHEMA, pid: process.pid, host: hostname(), nonce: randomUUID(), created_at: createdAt } };
}

// Creates the lock exclusively, then records its owner. If the owner cannot be recorded, the lock this call created is removed.
// The owner record, including the clock reading, is built before the lock file is created, so a refused clock leaves no lock state.
export function acquireLock({ lockPath, now = () => new Date().toISOString(), io = defaultIo }) {
  const built = ownerRecord(now);
  if (built.problem) return failure(built.problem);
  const { owner } = built;
  let fd;
  try {
    fd = io.openSync(lockPath, 'wx', 0o600);
  } catch (err) {
    return failure(err.code === 'EEXIST' ? BUSY : `ledger lock failed: ${err.code ?? err.message}`);
  }
  try {
    writeOwner(fd, owner, io);
    io.closeSync(fd);
    return { ok: true, owner };
  } catch (err) {
    closeQuietly(fd, io);
    removeQuietly(lockPath, io);
    return failure(`ledger lock could not record its owner: ${err.message}`);
  }
}

// Removes the lock this claim holds. A failure refuses the claim, and later claims stay refused until the lock is cleared.
export function releaseLock({ lockPath, io = defaultIo }) {
  try {
    io.unlinkSync(lockPath);
    return { ok: true, problems: [] };
  } catch (err) {
    return failure(`lock release failed; later claims are refused until the lock is cleared: ${err.code ?? err.message}`);
  }
}

// The lock's state for an operator. owner is null when the record is absent, empty, or not an owner record.
export function inspectLock({ lockPath, io = defaultIo }) {
  if (!io.existsSync(lockPath)) return { present: false, owner: null };
  let owner;
  try {
    const parsed = JSON.parse(io.readFileSync(lockPath, 'utf8'));
    owner = isOwnerRecord(parsed) ? parsed : null;
  } catch {
    owner = null;
  }
  return { present: true, owner };
}

// Why the lock must not be removed, or null when its owner is provably gone.
function ownershipProblem(owner, nonce) {
  if (!owner) return 'the lock has no valid owner record; it is not removed';
  if (owner.host !== hostname()) return 'the lock was created on another host; it is not removed';
  if (typeof nonce !== 'string' || owner.nonce !== nonce) return 'the nonce does not match the lock owner; it is not removed';
  if (isProcessAlive(owner.pid)) return 'the lock owner process is alive; it is not removed';
  return null;
}

// Operator recovery only. Removes the lock when every ownership check passes, and otherwise names the check that failed.
export function clearStaleLock({ lockPath, nonce, io = defaultIo }) {
  const lock = inspectLock({ lockPath, io });
  if (!lock.present) return failure('no lock is present');
  const problem = ownershipProblem(lock.owner, nonce);
  if (problem) return failure(problem);
  try {
    io.unlinkSync(lockPath);
    return { ok: true, problems: [] };
  } catch (err) {
    return failure(`the lock could not be removed: ${err.code ?? err.message}`);
  }
}
