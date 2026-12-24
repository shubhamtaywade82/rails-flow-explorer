// Live entry point: arguments, paths, artifact identity, the server gate, the environment allowlist, the test seam's refusal,
// and static checks of the production call order. Run: node --test test-real-live.mjs
// This suite never calls executeLive, never runs run-real.mjs, starts no server and makes no network request. Its temporary
// directories are created under the OS temporary directory and removed by this suite.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseLiveArgs, validateLivePaths, loadVerifiedArtifacts, startLiveServer } from './real-live.mjs';
import { liveServerEnv, INHERITED_NAMES, EXPLICIT_NAMES, LIVE_ENV_NAMES } from './real-environment.mjs';
import { runPlanWithTestTransport } from './real-test-seam.mjs';
import { BASE } from './real-base.mjs';
import { MANIFEST_REL, S0_ROOT } from './real-gate.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SELF = 'test-real-live.mjs';
const RAW_BASE = resolve(S0_ROOT, 'captures', 'raw');
const REPO_ROOT = resolve(S0_ROOT, '../..');
const TEST_ONLY = new Set(['real-fixtures.mjs', 'real-test-seam.mjs', 'fake-real-server.mjs']);
const ROOT_PREFIX = join(tmpdir(), 'rfe-e-real-live-tests-');
const RUN_ARGS = ['--run', '--run-id', 'RUN-LIVE-0001'];
const ARTIFACTS = [
  'experiments/006-real/real-ground-truth.json', 'experiments/006-real/real-oracle-base.json',
  'experiments/006-real/call-matrix-real.json', MANIFEST_REL,
];
const source = (name) => readFileSync(join(HERE, name), 'utf8');
const productionSources = () => readdirSync(HERE)
  .filter((f) => f.endsWith('.mjs') && !f.startsWith('test-') && !TEST_ONLY.has(f))
  .map((f) => [f, source(f)]);
const LIVE_SRC = source('real-live.mjs');
const LOCAL_SRC = source('real-local-checks.mjs');
const RAW_CHILD = existsSync(RAW_BASE) ? readdirSync(RAW_BASE, { withFileTypes: true }).find((d) => d.isDirectory()) : undefined;

let workRoot;
const freshDir = (name) => {
  const dir = join(workRoot, name);
  mkdirSync(dir);
  return dir;
};
function copyArtifacts(name) {
  const root = freshDir(name);
  for (const rel of ARTIFACTS) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    copyFileSync(join(S0_ROOT, rel), join(root, rel));
  }
  return root;
}

before(() => {
  workRoot = mkdtempSync(ROOT_PREFIX);
});
after(() => {
  if (workRoot && workRoot.startsWith(ROOT_PREFIX) && existsSync(workRoot)) rmSync(workRoot, { recursive: true, force: true });
});

describe('argument parsing', () => {
  const RAW = join(RAW_BASE, 'RUN-LIVE-0001');
  const LEDGER = join(tmpdir(), 'ledger-outside-repo');
  test('a complete argument list parses to exactly one run', () => {
    const parsed = parseLiveArgs([...RUN_ARGS, '--raw', RAW, '--ledger', LEDGER]);
    assert.equal(parsed.ok, true, parsed.errors.join('; '));
    assert.deepEqual(parsed.options, { run: true, runId: 'RUN-LIVE-0001', rawDir: RAW, ledgerDir: LEDGER });
  });
  test('--run alone is refused, every missing argument is reported, and a run identifier without --run is refused', () => {
    const alone = parseLiveArgs(['--run']);
    assert.equal(alone.ok, false);
    assert.equal(alone.options, null);
    const text = alone.errors.join(' | ');
    assert.match(text, /--run-id is required/);
    assert.match(text, /--raw is required/);
    assert.match(text, /--ledger is required/);
    const withoutRun = parseLiveArgs(['--run-id', 'RUN-LIVE-0001', '--raw', RAW, '--ledger', LEDGER]);
    assert.equal(withoutRun.ok, false);
    assert.match(withoutRun.errors.join(' '), /--run is required; --run alone does not authorise execution/);
  });
  test('a malformed run identifier is refused, including one that is actually another flag', () => {
    assert.match(parseLiveArgs([...RUN_ARGS.slice(0, 2), 'x', '--raw', RAW, '--ledger', LEDGER]).errors.join(' '), /--run-id is missing or malformed/);
    assert.match(parseLiveArgs(['--run', '--run-id', '--raw', RAW, '--ledger', LEDGER]).errors.join(' '), /--run-id is missing or malformed/);
  });
  test('relative directories are refused, and a flag value that begins with -- is treated as missing', () => {
    assert.match(parseLiveArgs([...RUN_ARGS, '--raw', 'captures/raw/x', '--ledger', LEDGER]).errors.join(' '), /--raw must be an absolute path/);
    assert.match(parseLiveArgs([...RUN_ARGS, '--raw', '--ledger', LEDGER]).errors.join(' '), /--raw must be an absolute path/);
    assert.match(parseLiveArgs([...RUN_ARGS, '--raw', RAW, '--ledger', 'ledger']).errors.join(' '), /--ledger must be an absolute path/);
  });
  test('an unknown flag is refused, and it is never ignored', () => {
    const parsed = parseLiveArgs([...RUN_ARGS, '--raw', RAW, '--ledger', LEDGER, '--server', 'other']);
    assert.equal(parsed.ok, false);
    assert.match(parsed.errors.join(' '), /unknown argument --server/);
  });
  test('a non-list argument is refused without throwing', () => {
    const parsed = parseLiveArgs('--run');
    assert.equal(parsed.ok, false);
    assert.match(parsed.errors.join(' '), /arguments must be a list/);
  });
});

describe('path validation writes nothing and refuses unsafe locations', () => {
  const LEDGER = join(tmpdir(), 'ledger-outside-repo');
  test('a run directory outside captures/raw is refused', () => {
    assert.match(validateLivePaths({ rawDir: join(tmpdir(), 'run'), ledgerDir: LEDGER }).join(' '), /must be a new directory under spikes\/s0\/captures\/raw/);
  });
  test('the captures/raw directory itself, and an escape through .. , are refused', () => {
    assert.match(validateLivePaths({ rawDir: RAW_BASE, ledgerDir: LEDGER }).join(' '), /must be a new directory under/);
    assert.match(validateLivePaths({ rawDir: join(RAW_BASE, '..', 'escape'), ledgerDir: LEDGER }).join(' '), /must be a new directory under/);
  });
  test('a run directory whose parent does not exist is refused', () => {
    const rawDir = join(RAW_BASE, 'no-such-parent-directory', 'run');
    assert.match(validateLivePaths({ rawDir, ledgerDir: LEDGER }).join(' '), /parent of the run directory does not exist/);
  });
  test('an existing run directory is refused: a run never overwrites an earlier run', {
    skip: RAW_CHILD ? false : 'no existing directory under captures/raw to test against',
  }, () => {
    const rawDir = join(RAW_BASE, RAW_CHILD.name);
    assert.match(validateLivePaths({ rawDir, ledgerDir: LEDGER }).join(' '), /already exists/);
  });
  test('a ledger inside the repository is refused, so no ledger file can be committed by accident', () => {
    assert.match(validateLivePaths({ rawDir: join(RAW_BASE, 'x'), ledgerDir: join(REPO_ROOT, 'ledger') }).join(' '), /must be outside the repository/);
  });
  test('a relative ledger directory is refused', () => {
    assert.match(validateLivePaths({ rawDir: join(RAW_BASE, 'x'), ledgerDir: 'ledger' }).join(' '), /must be an absolute path/);
  });
  test('a new run directory under captures/raw with an outside ledger has no problems', {
    skip: existsSync(RAW_BASE) ? false : 'captures/raw does not exist in this checkout',
  }, () => {
    const rawDir = join(RAW_BASE, `RUN-LIVE-${process.pid}-${Date.now()}`);
    assert.equal(existsSync(rawDir), false);
    assert.deepEqual(validateLivePaths({ rawDir, ledgerDir: LEDGER }), []);
    assert.equal(existsSync(rawDir), false, 'validation writes nothing');
  });
});

describe('artifact identity', () => {
  test('artifacts that cannot be read are refused, and no matrix or oracle is returned', () => {
    const result = loadVerifiedArtifacts({ root: freshDir('empty-root') });
    assert.match(result.problems.join(' '), /pinned artifact unreadable/);
    assert.equal(result.matrix, null);
    assert.equal(result.groundTruth, null);
    assert.equal(result.oracle, null);
  });
  test('the committed artifacts verify under the pins and the derivation', () => {
    assert.deepEqual(loadVerifiedArtifacts({ root: S0_ROOT }).problems, []);
  });
  test('a copy of the artifacts in the same layout verifies', () => {
    assert.deepEqual(loadVerifiedArtifacts({ root: copyArtifacts('copy-clean') }).problems, []);
  });
  test('a single changed byte in the oracle is refused by its file pin', () => {
    const root = copyArtifacts('copy-oracle');
    const path = join(root, 'experiments/006-real/real-oracle-base.json');
    writeFileSync(path, `${readFileSync(path, 'utf8')} `);
    assert.match(loadVerifiedArtifacts({ root }).problems.join(' '), /oracle file does not hash to its pin/);
  });
  test('a changed ground-truth file is refused by its pin and by regeneration', () => {
    const root = copyArtifacts('copy-truth');
    const path = join(root, 'experiments/006-real/real-ground-truth.json');
    writeFileSync(path, readFileSync(path, 'utf8').replace('"', '" '));
    const problems = loadVerifiedArtifacts({ root }).problems.join(' | ');
    assert.match(problems, /ground-truth file does not hash to its pin/);
  });
});

describe('the server gate: no process starts without a consumed authorization', () => {
  const refuses = /refused: no consumed authorization; the server is not started/;
  test('undefined, null, plain objects and look-alike tokens are refused before any process starts', () => {
    const rawDir = freshDir('no-server');
    const lookAlike = Object.freeze({ kind: 'consumed-authorization', run_id: 'RUN-LIVE-0001', seq: 1, entry_hash: 'x' });
    for (const token of [undefined, null, {}, lookAlike]) {
      assert.throws(() => startLiveServer(token, { rawDir }), refuses);
    }
    assert.deepEqual(readdirSync(rawDir), [], 'no server log or other file is created');
  });
});

describe('the environment allowlist', () => {
  const SECRETS = {
    GITHUB_TOKEN: 'SENTINEL-GITHUB', SSH_AUTH_SOCK: 'SENTINEL-SSH', AWS_ACCESS_KEY_ID: 'SENTINEL-AWS',
    ANTHROPIC_API_KEY: 'SENTINEL-API', GEM_HOME: '/gem-home', GEM_PATH: '/gem-path', RBENV_VERSION: '3.4.9',
    LD_PRELOAD: '/tmp/x.so', NODE_OPTIONS: '--require /tmp/x.js',
  };
  test('the disjoint inherited and explicit name lists make up the whole allowlist', () => {
    assert.deepEqual(INHERITED_NAMES.filter((n) => EXPLICIT_NAMES.includes(n)), []);
    assert.deepEqual([...LIVE_ENV_NAMES].sort(), [...INHERITED_NAMES, ...EXPLICIT_NAMES].sort());
  });
  test('only allowlisted names reach the server, and explicit values override the parent', () => {
    const env = liveServerEnv({
      HOME: '/home/u', LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8', TMPDIR: '/var/tmp', PATH: '/usr/bin',
      BUNDLE_PATH: '/evil', BUNDLE_FROZEN: 'false', RAILS_AI_CONTEXT_BOOT_TIMEOUT: '1', ...SECRETS,
    });
    assert.deepEqual(Object.keys(env).sort(), [...LIVE_ENV_NAMES].sort());
    assert.equal(env.PATH, `${BASE.ruby_bin}:/usr/bin`);
    assert.equal(env.BUNDLE_PATH, BASE.bundle_path);
    assert.equal(env.BUNDLE_FROZEN, 'true');
    assert.equal(env.RAILS_AI_CONTEXT_BOOT_TIMEOUT, BASE.boot_timeout_seconds);
    assert.equal(JSON.stringify(env).includes('SENTINEL'), false, 'no credential value is forwarded');
  });
  test('a missing PATH falls back to the system path, and absent inherited names are omitted', () => {
    const env = liveServerEnv({});
    assert.deepEqual(Object.keys(env).sort(), [...EXPLICIT_NAMES].sort());
    assert.equal(env.PATH, `${BASE.ruby_bin}:/usr/bin:/bin`);
  });
  test('a non-string inherited value is not forwarded', () => {
    assert.equal('HOME' in liveServerEnv({ HOME: 5 }), false);
  });
});

describe('the test seam refuses the real command', () => {
  test('the real command is refused by name and by path, before any transport starts', async () => {
    const rawDir = freshDir('seam-refused');
    const refused = /refused: the test transport will not run the real rails-ai-context command/;
    await assert.rejects(() => runPlanWithTestTransport({ rawDir, groundTruth: null, serverSpec: { command: BASE.gem, args: ['serve'] } }), refused);
    await assert.rejects(() => runPlanWithTestTransport({
      rawDir, groundTruth: null, serverSpec: { command: `${BASE.ruby_bin}/${BASE.gem}`, args: ['serve'] },
    }), refused);
    assert.deepEqual(readdirSync(rawDir), [], 'no transport log or status file is created');
  });
  test('the test transport requires an explicit command and argument list', async () => {
    await assert.rejects(() => runPlanWithTestTransport({ rawDir: freshDir('seam-bad'), groundTruth: null, serverSpec: { command: 'x' } }), TypeError);
  });
});

describe('static checks of the production live path', () => {
  test('executeLive takes the argument list alone: no gate, server, key or path override', () => {
    assert.match(LIVE_SRC, /export async function executeLive\(argv\) \{/);
  });
  test('the production order is parse, paths, identity, authorization, local checks, claim, server, plan', () => {
    const start = LIVE_SRC.indexOf('export async function executeLive(argv)');
    const body = LIVE_SRC.slice(start);
    const markers = [
      'parseLiveArgs(argv)', 'validateLivePaths({', 'loadVerifiedArtifacts({', 'authorizeLiveRun({', 'localChecks()',
      'consumeAuthorization({', 'mkdirSync(rawDir)', 'startLiveServer(claim.token', 'runPlanOverTransport({',
    ];
    const positions = markers.map((marker) => {
      const at = body.indexOf(marker);
      assert.notEqual(at, -1, `missing step: ${marker}`);
      return at;
    });
    assert.deepEqual(positions, [...positions].sort((a, b) => a - b));
  });
  test('nothing is written and no directory is made before the claim', () => {
    const body = LIVE_SRC.slice(LIVE_SRC.indexOf('export async function executeLive(argv)'));
    const before = body.slice(0, body.indexOf('consumeAuthorization({'));
    assert.equal(/writeFileSync\(|mkdirSync\(/.test(before), false);
  });
  test('a refused claim returns before any directory, file or server exists', () => {
    const body = LIVE_SRC.slice(LIVE_SRC.indexOf('export async function executeLive(argv)'));
    assert.match(body, /if \(!claim\.value\.ok\) return refusal\('authorization_refused'/);
  });
  test('the only process start is startStdioServer inside startLiveServer, with the allowlisted environment', () => {
    assert.equal(LIVE_SRC.match(/startStdioServer\(/g).length, 1);
    assert.equal(/child_process|\bspawn\(|execFile|\bexec\(/.test(LIVE_SRC), false);
    assert.match(LIVE_SRC, /env: liveServerEnv\(\)/);
  });
  test('no production module imports a test-only module', () => {
    for (const [name, text] of productionSources()) {
      assert.equal(/from '\.\/(real-fixtures|real-test-seam|fake-real-server)\.mjs'/.test(text), false, `${name} imports a test-only module`);
    }
  });
  test('networkChecks is defined once and called by no production module', () => {
    for (const [name, text] of productionSources()) {
      const calls = (text.match(/networkChecks\(/g) ?? []).length;
      assert.equal(calls, name === 'real-local-checks.mjs' ? 1 : 0, `${name} references networkChecks`);
    }
  });
  test('localChecks contains no fetch, install or server command; the gem fetch lives only in networkChecks', () => {
    const local = LOCAL_SRC.slice(LOCAL_SRC.indexOf('export function localChecks()'), LOCAL_SRC.indexOf('// Network-dependent.'));
    assert.equal(/'fetch'|'install'|'serve'|https?:/.test(local), false);
    assert.match(LOCAL_SRC.slice(LOCAL_SRC.indexOf('export function networkChecks')), /'fetch'/);
  });
  test('no other test file calls the live entry point or runs the live CLI', () => {
    const others = readdirSync(HERE).filter((f) => /^test-.*\.mjs$/.test(f) && f !== SELF);
    for (const name of others) {
      const text = source(name);
      assert.equal(/\bexecuteLive\(/.test(text), false, `${name} calls executeLive`);
      assert.equal(/from '\.\/run-real\.mjs'|join\(HERE, 'run-real\.mjs'\)/.test(text), false, `${name} imports or runs run-real.mjs`);
      assert.equal(/spawn(Sync)?\([\s\S]{0,300}?['"]--run['"]/.test(text), false, `${name} spawns a process with --run`);
    }
  });
});
