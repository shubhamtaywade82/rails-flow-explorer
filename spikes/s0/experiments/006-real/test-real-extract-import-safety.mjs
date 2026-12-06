// Import-safety and direct-execution tests for extract-real-ground-truth.mjs. real-gate.mjs imports it, so importing
// make-freeze-real.mjs reaches it too. Each test runs on a copy of spikes/s0 inside a temporary directory, and runs the
// modules only in child processes whose TMPDIR is inside that directory. This file never imports the modules itself.
//
// Optional environment: UNSUPPORTED_NODE (colon-separated absolute paths to node binaries below Node 24.2, which lack
// import.meta.main; those tests are skipped without it).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SOURCE_S0 = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const EXTRACT = join('experiments', '006-real', 'extract-real-ground-truth.mjs');
const FREEZE = join('experiments', '006-real', 'make-freeze-real.mjs');
const CANDIDATE = join('experiments', '006-real', 'freeze-candidate-real.json');
const SRC = join('ground-truth', 'expected-results.yml');
const SENTINEL = 'PRE-EXISTING CANDIDATE SENTINEL\n';
const PAST = new Date('2020-01-02T03:04:05Z');
const UNSUPPORTED = (process.env.UNSUPPORTED_NODE ?? '').split(':').filter(Boolean);
const roots = [];

after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const url = (path) => pathToFileURL(path).href;
const label = (candidate) => (candidate ? 'present' : 'absent');

// A fresh workspace: a copy of spikes/s0 without captures, a symlink to the extract module, an importer in another directory,
// a tmp directory for TMPDIR, an output path, and a pre-existing candidate when requested.
function stage({ candidate }) {
  const root = mkdtempSync(join(tmpdir(), 'rfe-extract-safety-'));
  roots.push(root);
  const s0 = join(root, 's0');
  cpSync(SOURCE_S0, s0, { recursive: true, filter: (src) => relative(SOURCE_S0, src).split(sep)[0] !== 'captures' });
  const elsewhere = join(root, 'elsewhere');
  mkdirSync(elsewhere);
  mkdirSync(join(root, 'tmp'));
  const link = join(elsewhere, 'extract-link.mjs');
  symlinkSync(join(s0, EXTRACT), link);
  const importer = join(elsewhere, 'importer.mjs');
  writeFileSync(importer, 'await import(process.env.TARGET_URL);\n');
  const file = join(s0, CANDIDATE);
  rmSync(file, { force: true });
  if (candidate) {
    writeFileSync(file, SENTINEL);
    utimesSync(file, PAST, PAST);
  }
  return {
    root, file, importer, link, tmp: join(root, 'tmp'), out: join(root, 'out.json'),
    extract: join(s0, EXTRACT), freeze: join(s0, FREEZE), src: join(s0, SRC),
  };
}

// Every file, directory and symlink under root, with content digests, sizes and modification times for files.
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
        entries.set(key, { sha: createHash('sha256').update(readFileSync(path)).digest('hex'), size: st.size, mtimeMs: st.mtimeMs });
      }
    }
  };
  walk(root);
  return entries;
}

// The sorted differences between two snapshots: "added", "removed" or "changed", then the relative path.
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

// Runs a command in a child process whose TMPDIR is the staged tmp directory.
function exec(command, args, { cwd, tmp, env = {}, input }) {
  return spawnSync(command, args, { cwd, input, encoding: 'utf8', env: { ...process.env, ...env, TMPDIR: tmp } });
}

const runNode = (args, options) => exec(process.execPath, args, options);

// The pre-existing candidate must keep its bytes and its modification time.
function assertSentinelIntact(file) {
  assert.equal(readFileSync(file, 'utf8'), SENTINEL);
  assert.equal(statSync(file).mtimeMs, PAST.getTime());
}

// Import modes for either module. The adversarial mode passes the extract path as a positional argument, followed by the
// source and output paths. Before the fix, that argument made the extract module write the output file on import.
const IMPORT_MODES = {
  'node -e with the extract path and two more arguments': (s, subject) => ({
    args: ['-e', 'import(process.env.TARGET_URL)', s.extract, s.src, s.out],
    env: { TARGET_URL: url(subject) },
  }),
  'node -e with no argument': (s, subject) => ({ args: ['-e', 'import(process.env.TARGET_URL)'], env: { TARGET_URL: url(subject) } }),
  'the real path': (s, subject) => ({ args: [s.importer], env: { TARGET_URL: url(subject) } }),
  '--import': (s, subject) => ({ args: ['--import', url(subject), s.importer], env: { TARGET_URL: url(subject) } }),
  'stdin': (s, subject) => ({ args: ['-'], input: 'await import(process.env.TARGET_URL);\n', env: { TARGET_URL: url(subject) } }),
};

for (const candidate of [false, true]) {
  for (const subjectName of ['extract', 'make-freeze']) {
    for (const [mode, build] of Object.entries(IMPORT_MODES)) {
      test(`importing ${subjectName} through ${mode} changes nothing (candidate ${label(candidate)})`, () => {
        const s = stage({ candidate });
        const subject = subjectName === 'extract' ? s.extract : s.freeze;
        const { args, env, input } = build(s, subject);
        const before = snapshot(s.root);
        assert.ok(before.has('tmp'), 'TMPDIR is inside the whole-tree snapshot');
        const result = runNode(args, { cwd: s.root, tmp: s.tmp, env, input });
        assert.equal(result.status, 0, result.stderr);
        assert.equal(result.stdout, '');
        assert.equal(result.stderr, '');
        assert.deepEqual(differences(before, snapshot(s.root)), []);
        if (candidate) assertSentinelIntact(s.file);
      });
    }
  }
}

// Direct execution keeps its behaviour: it writes exactly the output file, and the output is the derived manifest.
const DIRECT = {
  'an absolute path': (s) => ({ args: [s.extract, s.src, s.out], cwd: s.root }),
  'a relative path': (s) => ({ args: ['extract-real-ground-truth.mjs', s.src, s.out], cwd: dirname(s.extract) }),
  'a symlinked path': (s) => ({ args: [s.link, s.src, s.out], cwd: s.root }),
};

for (const [name, invoke] of Object.entries(DIRECT)) {
  test(`running extract directly through ${name} writes only the output file`, () => {
    const s = stage({ candidate: false });
    const before = snapshot(s.root);
    const { args, cwd } = invoke(s);
    const result = runNode(args, { cwd, tmp: s.tmp });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(differences(before, snapshot(s.root)), ['added out.json']);
    const written = JSON.parse(readFileSync(s.out, 'utf8'));
    assert.equal(written.schema, 'real-ground-truth-derived-v1');
    assert.equal(written.pair_count, 31);
    assert.equal(written.unique_file_count, 29);
    assert.equal(JSON.parse(result.stdout).pairs, 31);
  });
}

// Real runtimes below Node 24.2. Some lack import.meta.main, so a direct run may write nothing; the only permitted change is
// the output file, and importing must change nothing. make-freeze-real.mjs must still reject these runtimes before it writes.
for (const bin of UNSUPPORTED) {
  const version = exec(bin, ['--version'], { cwd: tmpdir(), tmp: tmpdir() }).stdout.trim();

  test(`${version} importing extract through node -e with its path as an argument changes nothing`, () => {
    const s = stage({ candidate: false });
    const before = snapshot(s.root);
    const result = exec(bin, ['-e', 'import(process.env.TARGET_URL)', s.extract, s.src, s.out], { cwd: s.root, tmp: s.tmp, env: { TARGET_URL: url(s.extract) } });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(differences(before, snapshot(s.root)), []);
  });

  test(`${version} importing make-freeze through node -e with the extract path changes nothing and is rejected`, () => {
    const s = stage({ candidate: false });
    const before = snapshot(s.root);
    const result = exec(bin, ['-e', 'import(process.env.TARGET_URL)', s.extract, s.src, s.out], { cwd: s.root, tmp: s.tmp, env: { TARGET_URL: url(s.freeze) } });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /requires Node\.js 24\.3\.0 or later/);
    assert.deepEqual(differences(before, snapshot(s.root)), []);
  });

  test(`${version} direct run of extract changes nothing beyond the output file`, () => {
    const s = stage({ candidate: false });
    const before = snapshot(s.root);
    exec(bin, [s.extract, s.src, s.out], { cwd: s.root, tmp: s.tmp });
    assert.ok(differences(before, snapshot(s.root)).every((line) => line === 'added out.json'), 'only the output file may change');
  });
}

// The static form of the rule: the module has no argv-based entry detection.
test('extract-real-ground-truth.mjs has no argv-based entry detection', () => {
  const source = readFileSync(join(SOURCE_S0, EXTRACT), 'utf8');
  assert.doesNotMatch(source, /process\.argv\[1\]/);
  assert.match(source, /^if \(import\.meta\.main === true\) \{$/m);
});
