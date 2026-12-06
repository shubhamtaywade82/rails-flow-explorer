// Import-safety regression tests for make-freeze-real.mjs. Each test works on a copy of spikes/s0 inside a temporary
// directory, and runs the module only in child processes whose TMPDIR is inside that directory. This file never imports
// the module itself, and it never writes to the repository or to the real candidate.
//
// Optional environment: TSX_BIN (absolute path to tsx; the tsx tests are skipped without it), UNSUPPORTED_NODE (colon-separated
// absolute paths to node binaries below the minimum; those tests are skipped without it), and KEEP_IMPORT_SAFETY_WORKSPACES
// (any value: the temporary workspaces are kept and their locations are printed).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SOURCE_S0 = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const MODULE = join('experiments', '006-real', 'make-freeze-real.mjs');
const CANDIDATE = join('experiments', '006-real', 'freeze-candidate-real.json');
const SENTINEL = 'PRE-EXISTING CANDIDATE SENTINEL\n';
const PAST = new Date('2020-01-02T03:04:05Z');
const TSX_BIN = process.env.TSX_BIN;
const TSX_RUNTIME_DIR = join('tmp', 'tsx-0');
const KEEP = process.env.KEEP_IMPORT_SAFETY_WORKSPACES;
const roots = [];

after(() => {
  if (KEEP) {
    process.stderr.write(`import-safety workspaces kept:\n${roots.map((r) => `  ${r}`).join('\n')}\n`);
    return;
  }
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const url = (path) => pathToFileURL(path).href;
const label = (candidate) => (candidate ? 'present' : 'absent');

// A fresh workspace: a copy of spikes/s0 without captures, a tmp directory, and an elsewhere directory holding a symlink
// to the module, an importer, a no-op module, and a writer that writes on import (for the harness self-test).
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
  writeFileSync(importer, 'await import(process.env.TARGET_URL);\n');
  const noop = join(elsewhere, 'noop.mjs');
  writeFileSync(noop, 'export {};\n');
  const writer = join(elsewhere, 'writer.mjs');
  writeFileSync(writer, "import { writeFileSync } from 'node:fs';\nwriteFileSync(new URL('./written-on-import.txt', import.meta.url), 'x');\n");
  const file = join(s0, CANDIDATE);
  rmSync(file, { force: true });
  if (candidate) {
    writeFileSync(file, SENTINEL);
    utimesSync(file, PAST, PAST);
  }
  return { root, s0, file, elsewhere, importer, link, noop, writer, tmp: join(root, 'tmp'), module: join(s0, MODULE) };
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

// Runs a command in a child process. TMPDIR points at the staged tmp directory, so temporary files are in the snapshot.
function exec(command, args, { cwd, tmp, env = {}, input }) {
  return spawnSync(command, args, { cwd, input, encoding: 'utf8', env: { ...process.env, ...env, TMPDIR: tmp } });
}

const runNode = (args, options) => exec(process.execPath, args, options);

// The pre-existing candidate must keep its bytes and its modification time.
function assertSentinelIntact(file) {
  assert.equal(readFileSync(file, 'utf8'), SENTINEL);
  assert.equal(statSync(file).mtimeMs, PAST.getTime());
}

// A run that writes must write exactly the candidate path, and the candidate must be the record the module builds.
// `allowed` lists differences that belong to the launcher rather than the module (only tsx uses it).
function assertOnlyCandidateWritten(s, before, { candidate, result, allowed = [] }) {
  assert.equal(result.status, 0, result.stderr);
  const changes = differences(before, snapshot(s.root)).filter((line) => !allowed.includes(line));
  assert.deepEqual(changes, [`${candidate ? 'changed' : 'added'} ${join('s0', CANDIDATE)}`]);
  const written = JSON.parse(readFileSync(s.file, 'utf8'));
  assert.equal(written.status, 'CANDIDATE_NOT_APPROVED');
  assert.deepEqual(written.approvals, []);
  const summary = JSON.parse(result.stdout);
  assert.equal(summary.candidate, 'freeze-candidate-real.json');
  assert.equal(summary.covered, Object.keys(written.covered).length);
  assert.equal(summary.covered_digest, written.covered_digest);
}

// Import modes. Each returns the node arguments, the environment and optional stdin. None of them may write.
const IMPORT_MODES = {
  'the real path': (s) => ({ args: [s.importer], env: { TARGET_URL: url(s.module) } }),
  'a symlinked path': (s) => ({ args: [s.importer], env: { TARGET_URL: url(s.link) } }),
  'a URL with a query string': (s) => ({ args: [s.importer], env: { TARGET_URL: `${url(s.module)}?import-check=1` } }),
  'node -e with the module path as a positional argument': (s) => ({
    args: ['-e', 'import(process.env.TARGET_URL)', s.module],
    env: { TARGET_URL: url(s.module) },
  }),
  'node -e with no argument': (s) => ({ args: ['-e', 'import(process.env.TARGET_URL)'], env: { TARGET_URL: url(s.module) } }),
  '--import': (s) => ({ args: ['--import', url(s.module), s.importer], env: { TARGET_URL: url(s.noop) } }),
  'stdin': (s) => ({ args: ['-'], input: 'await import(process.env.TARGET_URL);\n', env: { TARGET_URL: url(s.module) } }),
};

for (const candidate of [false, true]) {
  for (const [name, mode] of Object.entries(IMPORT_MODES)) {
    test(`importing through ${name} changes nothing (candidate ${label(candidate)})`, () => {
      const s = stage({ candidate });
      const { args, env, input } = mode(s);
      const before = snapshot(s.root);
      const result = runNode(args, { cwd: s.root, tmp: s.tmp, env, input });
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stdout, '');
      assert.equal(result.stderr, '');
      assert.deepEqual(differences(before, snapshot(s.root)), []);
      if (candidate) assertSentinelIntact(s.file);
    });
  }
}

// Direct execution modes. Each must write exactly the candidate path.
const RUN_MODES = {
  'an absolute path': (s) => ({ args: [s.module], cwd: s.root }),
  'a relative path': (s) => ({ args: ['make-freeze-real.mjs'], cwd: dirname(s.module) }),
  'a symlinked path': (s) => ({ args: [s.link], cwd: s.root }),
};

for (const candidate of [false, true]) {
  for (const [name, invoke] of Object.entries(RUN_MODES)) {
    test(`running directly through ${name} writes only the candidate (candidate ${label(candidate)})`, () => {
      const s = stage({ candidate });
      const before = snapshot(s.root);
      const { args, cwd } = invoke(s);
      assertOnlyCandidateWritten(s, before, { candidate, result: runNode(args, { cwd, tmp: s.tmp }) });
    });
  }
}

for (const candidate of [false, true]) {
  test(`running through tsx writes only the candidate (candidate ${label(candidate)})`, { skip: TSX_BIN ? false : 'TSX_BIN is not set' }, () => {
    const s = stage({ candidate });
    const before = snapshot(s.root);
    // tsx creates an empty runtime directory under TMPDIR. It is the only launcher artifact allowed, and it must stay empty.
    const result = exec(TSX_BIN, [s.module], { cwd: s.root, tmp: s.tmp, env: { TSX_DISABLE_CACHE: '1' } });
    const runtime = join(s.root, TSX_RUNTIME_DIR);
    if (existsSync(runtime)) assert.deepEqual(readdirSync(runtime), []);
    assertOnlyCandidateWritten(s, before, { candidate, result, allowed: [`added ${TSX_RUNTIME_DIR}`] });
  });
}

// The version gate has already passed on a supported runtime, so the entry check is exercised separately: its type check is
// forced to fail in a temporary copy. Nothing may be written, for a direct run or an import.
function simulateNonBooleanEntry(s) {
  const text = readFileSync(s.module, 'utf8');
  assert.equal((text.match(/typeof import\.meta\.main/g) ?? []).length, 1, 'the module must type-check import.meta.main once');
  writeFileSync(s.module, text.replace('typeof import.meta.main', 'typeof undefined'));
}

for (const candidate of [false, true]) {
  test(`a non-boolean entry check fails on a direct run and changes nothing (candidate ${label(candidate)})`, () => {
    const s = stage({ candidate });
    simulateNonBooleanEntry(s);
    const before = snapshot(s.root);
    assert.ok(before.has('tmp'), 'TMPDIR is inside the whole-tree snapshot');
    const result = runNode([s.module], { cwd: s.root, tmp: s.tmp });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /cannot determine its entry point/);
    assert.deepEqual(differences(before, snapshot(s.root)), []);
    if (candidate) assertSentinelIntact(s.file);
  });
}

// Real runtimes below the minimum. UNSUPPORTED_NODE lists absolute paths to such node binaries, separated by colons. Without
// it these tests are skipped. The CI job provides no such binaries, so it skips them and enforces only the exact 24.3.0 floor.
const UNSUPPORTED = (process.env.UNSUPPORTED_NODE ?? '').split(':').filter(Boolean);

// The rejection must come from the version gate, name the runtime's own version, and write nothing to stdout.
function assertRejected(result, version) {
  assert.notEqual(result.status, 0);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /requires Node\.js 24\.3\.0 or later; this runtime is \d+\.\d+\.\d+\. Nothing was written\./);
  assert.ok(result.stderr.includes(`this runtime is ${version.replace(/^v/, '')}.`), result.stderr);
}

for (const bin of UNSUPPORTED) {
  const version = exec(bin, ['--version'], { cwd: tmpdir(), tmp: tmpdir() }).stdout.trim();
  for (const candidate of [false, true]) {
    test(`${version} rejects import and changes nothing (candidate ${label(candidate)})`, () => {
      const s = stage({ candidate });
      const before = snapshot(s.root);
      assert.ok(before.has('tmp'), 'TMPDIR is inside the whole-tree snapshot');
      assertRejected(exec(bin, [s.importer], { cwd: s.root, tmp: s.tmp, env: { TARGET_URL: url(s.module) } }), version);
      assert.deepEqual(differences(before, snapshot(s.root)), []);
      if (candidate) assertSentinelIntact(s.file);
    });

    test(`${version} rejects a direct run and changes nothing (candidate ${label(candidate)})`, () => {
      const s = stage({ candidate });
      const before = snapshot(s.root);
      assert.ok(before.has('tmp'), 'TMPDIR is inside the whole-tree snapshot');
      assertRejected(exec(bin, [s.module], { cwd: s.root, tmp: s.tmp }), version);
      assert.deepEqual(differences(before, snapshot(s.root)), []);
      if (candidate) assertSentinelIntact(s.file);
    });
  }
}

// The engine floor is part of the compatibility decision, so it is pinned here.
test('package.json declares the Node floor of 24.3.0', () => {
  const pkg = JSON.parse(readFileSync(join(SOURCE_S0, '..', '..', 'package.json'), 'utf8'));
  assert.equal(pkg.engines.node, '>=24.3.0');
});

// pnpm enforces the engine range only when engineStrict is set in pnpm-workspace.yaml.
test('pnpm-workspace.yaml enables engineStrict', () => {
  const workspace = readFileSync(join(SOURCE_S0, '..', '..', 'pnpm-workspace.yaml'), 'utf8');
  assert.match(workspace, /^engineStrict: true$/m);
});

// CI keeps the latest-24 job, and adds a job pinned to exactly Node 24.3.0. Every action must be pinned to a commit SHA.
test('CI keeps the latest-24 job and pins a Node 24.3.0 compatibility job', () => {
  const workflow = readFileSync(join(SOURCE_S0, '..', '..', '.github', 'workflows', 'ci.yml'), 'utf8');
  assert.match(workflow, /^ {2}node-ci:$/m);
  assert.match(workflow, /node-versions: '\["24"\]'/);
  assert.match(workflow, /^ {2}node-24-3-0-compat:$/m);
  assert.match(workflow, /node-version: '24\.3\.0'/);
  assert.match(workflow, /const want = 'v24\.3\.0'; if \(process\.version !== want\)/);
  assert.match(workflow, /spikes\/s0\/experiments\/006-real\/test-real-import-safety\.mjs/);
  for (const [, ref] of workflow.matchAll(/uses: (\S+)/g)) assert.match(ref, /@[0-9a-f]{40}$/, ref);
});

// Harness self-test: the snapshot logic must report a write made on import by a synthetic module.
test('the harness reports a write made on import by a synthetic module', () => {
  const s = stage({ candidate: false });
  const before = snapshot(s.root);
  const result = runNode([s.importer], { cwd: s.root, tmp: s.tmp, env: { TARGET_URL: url(s.writer) } });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(differences(before, snapshot(s.root)), [`added ${join('elsewhere', 'written-on-import.txt')}`]);
});
