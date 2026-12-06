// Import-safety regression tests for make-freeze-real.mjs. Each test works on a copy of spikes/s0 inside a temporary
// directory, and runs the module only in child processes whose TMPDIR is inside that directory. This file never imports
// the module itself, and it never writes to the repository or to the real candidate.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SOURCE_S0 = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const MODULE = join('experiments', '006-real', 'make-freeze-real.mjs');
const CANDIDATE = join('experiments', '006-real', 'freeze-candidate-real.json');
const SENTINEL = 'PRE-EXISTING CANDIDATE SENTINEL\n';
const PAST = new Date('2020-01-02T03:04:05Z');
const IMPORTER = 'await import(process.env.TARGET_URL);\n';
const roots = [];

after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

// A fresh workspace: a copy of spikes/s0 without captures, a tmp directory, a symlink to the module, and a main script in
// another directory that imports the module through the TARGET_URL environment variable.
function stage({ candidate }) {
  const root = mkdtempSync(join(tmpdir(), 'rfe-import-safety-'));
  roots.push(root);
  const s0 = join(root, 's0');
  cpSync(SOURCE_S0, s0, { recursive: true, filter: (src) => relative(SOURCE_S0, src).split(sep)[0] !== 'captures' });
  const elsewhere = join(root, 'elsewhere');
  mkdirSync(elsewhere);
  mkdirSync(join(root, 'tmp'));
  const link = join(elsewhere, 'freeze-link.mjs');
  symlinkSync(join(s0, MODULE), link);
  const importer = join(elsewhere, 'importer.mjs');
  writeFileSync(importer, IMPORTER);
  const file = join(s0, CANDIDATE);
  rmSync(file, { force: true });
  if (candidate) {
    writeFileSync(file, SENTINEL);
    utimesSync(file, PAST, PAST);
  }
  return { s0, file, importer, link, tmp: join(root, 'tmp'), root, module: join(s0, MODULE) };
}

// Every file, directory and symlink under root. Files are recorded with their content digest, size and modification time.
function snapshot(root) {
  const entries = new Map();
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      const st = lstatSync(path);
      const key = relative(root, path);
      if (st.isSymbolicLink()) entries.set(key, { link: true });
      else if (st.isDirectory()) {
        entries.set(key, { dir: true });
        walk(path);
      } else {
        const sha = createHash('sha256').update(readFileSync(path)).digest('hex');
        entries.set(key, { sha, size: st.size, mtimeMs: st.mtimeMs });
      }
    }
  };
  walk(root);
  return entries;
}

// The sorted differences between two snapshots, as "added", "removed" or "changed" followed by the relative path.
function differences(before, after) {
  const out = [];
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const a = before.get(key);
    const b = after.get(key);
    if (!a) out.push(`added ${key}`);
    else if (!b) out.push(`removed ${key}`);
    else if (JSON.stringify(a) !== JSON.stringify(b)) out.push(`changed ${key}`);
  }
  return out.sort();
}

// Runs node in a child process. TMPDIR points at the staged tmp directory, so temporary files are in the snapshot.
function run(args, { cwd, tmp, env = {} }) {
  return spawnSync(process.execPath, args, { cwd, encoding: 'utf8', env: { ...process.env, ...env, TMPDIR: tmp } });
}

// The pre-existing candidate must keep its bytes and its modification time.
function assertSentinelIntact(file) {
  assert.equal(readFileSync(file, 'utf8'), SENTINEL);
  assert.equal(statSync(file).mtimeMs, PAST.getTime());
}

const IMPORT_PATHS = {
  'the real path': (s) => pathToFileURL(s.module).href,
  'a symlinked path': (s) => pathToFileURL(s.link).href,
  'a URL with a query string': (s) => `${pathToFileURL(s.module).href}?import-check=1`,
};

for (const candidate of [false, true]) {
  for (const [name, urlOf] of Object.entries(IMPORT_PATHS)) {
    test(`importing through ${name} changes nothing (candidate ${candidate ? 'present' : 'absent'})`, () => {
      const s = stage({ candidate });
      const before = snapshot(s.root);
      const result = run([s.importer], { cwd: s.root, tmp: s.tmp, env: { TARGET_URL: urlOf(s) } });
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stdout, '');
      assert.equal(result.stderr, '');
      assert.deepEqual(differences(before, snapshot(s.root)), []);
      if (candidate) assertSentinelIntact(s.file);
    });
  }
}

const RUN_PATHS = {
  'an absolute path': (s) => ({ args: [s.module], cwd: s.root }),
  'a relative path': (s) => ({ args: ['make-freeze-real.mjs'], cwd: dirname(s.module) }),
  'a symlinked path': (s) => ({ args: [s.link], cwd: s.root }),
};

for (const candidate of [false, true]) {
  for (const [name, invoke] of Object.entries(RUN_PATHS)) {
    test(`running directly through ${name} writes only the candidate (candidate ${candidate ? 'present' : 'absent'})`, () => {
      const s = stage({ candidate });
      const before = snapshot(s.root);
      const { args, cwd } = invoke(s);
      const result = run(args, { cwd, tmp: s.tmp });
      assert.equal(result.status, 0, result.stderr);
      assert.deepEqual(differences(before, snapshot(s.root)), [`${candidate ? 'changed' : 'added'} ${join('s0', CANDIDATE)}`]);
      const written = JSON.parse(readFileSync(s.file, 'utf8'));
      assert.equal(written.status, 'CANDIDATE_NOT_APPROVED');
      assert.deepEqual(written.approvals, []);
      const summary = JSON.parse(result.stdout);
      assert.equal(summary.candidate, 'freeze-candidate-real.json');
      assert.equal(summary.covered, Object.keys(written.covered).length);
      assert.equal(summary.covered_digest, written.covered_digest);
    });
  }
}
