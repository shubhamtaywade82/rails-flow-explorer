// E-REAL authorization gate tests. Run: node --test test-real-gate.mjs
// The pure verification functions take an in-memory key. The production wrappers take no key and verify against the pinned key,
// which is null in this revision, so they refuse even a fully authorised record. Staged copies of the covered artifacts live in
// a temporary directory that this suite creates and removes. No server starts and no network is used.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateKeyPairSync } from 'node:crypto';
import {
  artifactPinProblems, authorizeLiveRun, buildFreezeRecord, checkFreezeGate, coverageProblems, freezeProblems, oracleRegenerationProblems,
  MANIFEST_REL, REQUIRED_COVERED, S0_ROOT,
} from './real-gate.mjs';
import { authorisedRecord, getTestAuthority, haveCheckout, CHECKOUT } from './real-fixtures.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT_PREFIX = join(tmpdir(), 'rfe-e-real-gate-tests-');
const EXEC = 'AUTHORIZED_FOR_EXECUTION';
const RUN = 'TEST-RUN-0001';
const UNAUTHORISED = /no authorization key is pinned/;
const testKey = () => getTestAuthority().publicKey;
const OTHER = generateKeyPairSync('ed25519', { publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const ABSENT = join(HERE, 'absent-freeze-gate-tests.json');   // never created
let scratch;
let stageCount = 0;

before(() => {
  scratch = mkdtempSync(ROOT_PREFIX);
});
after(() => {
  if (scratch && scratch.startsWith(ROOT_PREFIX) && existsSync(scratch)) rmSync(scratch, { recursive: true, force: true });
});

// A copy of every covered artifact at its relative path, so a test can alter one without touching the repository.
function stage(name) {
  stageCount += 1;
  const root = join(scratch, `${stageCount}-${name}`);
  for (const rel of REQUIRED_COVERED) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    cpSync(join(S0_ROOT, rel), join(root, rel));
  }
  return root;
}

const checkExec = (freeze, root, extra = {}) => freezeProblems({ freeze, root, publicKeyPem: testKey(), requiredState: EXEC, runId: RUN, ...extra });

describe('the pure freeze check, by state', () => {
  let root;
  before(() => { root = stage('states'); });

  test('a fully authorised record over unchanged artifacts passes for execution with the test key', () => {
    assert.deepEqual(checkExec(authorisedRecord(root), root), []);
  });
  test('a candidate is refused for execution: its state is CANDIDATE_NOT_APPROVED', () => {
    const candidate = buildFreezeRecord({ root, paths: REQUIRED_COVERED });
    assert.deepEqual(checkExec(candidate, root), ['freeze is CANDIDATE_NOT_APPROVED; AUTHORIZED_FOR_EXECUTION is required']);
  });
  test('a FROZEN record satisfies scoring but not execution', () => {
    const frozen = authorisedRecord(root, REQUIRED_COVERED, 'FROZEN');
    assert.deepEqual(freezeProblems({ freeze: frozen, root, publicKeyPem: testKey(), requiredState: 'FROZEN' }), []);
    assert.ok(checkExec(frozen, root).includes('freeze is FROZEN; AUTHORIZED_FOR_EXECUTION is required'));
  });
  test('an execution check needs a run identifier, and it must match the one the authorisation is bound to', () => {
    const f = authorisedRecord(root, REQUIRED_COVERED, EXEC, RUN);
    assert.ok(checkExec(f, root, { runId: null }).includes('a valid run identifier is required for execution'));
    assert.ok(checkExec(f, root, { runId: 'TEST-RUN-0002' }).includes('the authorization is bound to a different run identifier'));
  });
  test('with no pinned key, a fully authorised record is refused', () => {
    const problems = freezeProblems({ freeze: authorisedRecord(root), root, requiredState: EXEC, runId: RUN });
    assert.ok(problems.some((p) => UNAUTHORISED.test(p)), JSON.stringify(problems));
  });
  test('an approval checked against another key is refused', () => {
    const problems = freezeProblems({ freeze: authorisedRecord(root), root, publicKeyPem: OTHER.publicKey, requiredState: EXEC, runId: RUN });
    assert.ok(problems.some((p) => p.includes('does not verify')));
  });
  test('an approval edited after signing is refused', () => {
    const f = authorisedRecord(root);
    f.approvals[1].approved_by = 'someone else';
    assert.ok(checkExec(f, root).some((p) => p.includes('does not verify')));
  });
  test('an edited covered digest is refused', () => {
    const f = authorisedRecord(root);
    f.covered_digest = '0'.repeat(64);
    assert.ok(checkExec(f, root).includes('freeze covered_digest does not match its covered hashes'));
  });
  test('an unknown schema is refused', () => {
    const f = authorisedRecord(root);
    f.schema = 'real-freeze-v1';
    assert.ok(checkExec(f, root).includes('unknown freeze schema'));
  });
  test('a state name that is not exact is refused, and is not compared numerically', () => {
    assert.deepEqual(
      freezeProblems({ freeze: authorisedRecord(root), root, publicKeyPem: testKey(), requiredState: 'frozen' }),
      ['required state "frozen" is not a valid authorization state'],
    );
  });
  test('a covered artifact changed after authorisation is refused', () => {
    const f = authorisedRecord(root);
    const altered = stage('altered-score');
    appendFileSync(join(altered, 'experiments/006-real/score-real.mjs'), '\n// a changed byte\n');
    assert.ok(checkExec(f, altered).includes('artifact changed since the freeze: experiments/006-real/score-real.mjs'));
  });
  test('a covered artifact deleted after authorisation is refused', () => {
    const f = authorisedRecord(root);
    const gone = stage('deleted-run');
    rmSync(join(gone, 'experiments/006-real/run-real.mjs'));
    assert.ok(checkExec(f, gone).includes('covered artifact missing: experiments/006-real/run-real.mjs'));
  });
  test('a record that omits a required artifact is refused', () => {
    const paths = REQUIRED_COVERED.filter((p) => !p.endsWith('real-gate.mjs'));
    assert.ok(checkExec(authorisedRecord(root, paths), root).includes('freeze does not cover experiments/006-real/real-gate.mjs'));
  });
  test('the approval register is not covered, so editing it changes no freeze', () => {
    assert.equal(REQUIRED_COVERED.some((p) => p.endsWith('approval-register.md')), false);
    const f = authorisedRecord(root);
    const altered = stage('register');
    writeFileSync(join(altered, 'experiments/006-real/approval-register.md'), 'an edited, non-authoritative register\n');
    assert.deepEqual(checkExec(f, altered), []);
  });
});

describe('the coverage list', () => {
  test('every covered path exists in this checkout', () => {
    assert.deepEqual(REQUIRED_COVERED.filter((p) => !existsSync(join(S0_ROOT, p))), []);
  });
  test('no covered path is listed twice', () => {
    assert.equal(new Set(REQUIRED_COVERED).size, REQUIRED_COVERED.length);
  });
});

// The evidence artefacts the review relied on (F.6). Each is hashed byte for byte, like every other covered artefact.
const EVIDENCE = [
  'experiments/006-real/call-matrix-real.md',
  'experiments/006-real/planning-prediction-real.md',
  'experiments/006-real/rg-parity-base-post-boot.json',
];
const ORDER_SUITE = 'experiments/006-real/test-real-approval-order.mjs';
const basename = (rel) => rel.split('/').pop();

describe('the evidence artefacts and the order suite are covered', () => {
  test('each evidence artefact and the approval-order suite is covered, and a candidate made without it is refused', () => {
    for (const rel of [...EVIDENCE, ORDER_SUITE]) {
      assert.ok(REQUIRED_COVERED.includes(rel), `${rel} is not covered`);
      const without = buildFreezeRecord({ root: S0_ROOT, paths: REQUIRED_COVERED.filter((p) => p !== rel) });
      assert.ok(coverageProblems({ freeze: without, root: S0_ROOT }).includes(`freeze does not cover ${rel}`), rel);
    }
  });
  test('a clean staged copy of every covered artefact has no coverage problems', () => {
    const root = stage('clean-evidence');
    assert.deepEqual(coverageProblems({ freeze: buildFreezeRecord({ root, paths: REQUIRED_COVERED }), root }), []);
  });
});

describe('an evidence artefact changed or truncated after the freeze is refused', () => {
  test('appending one byte to any evidence artefact after the freeze is refused', () => {
    for (const rel of EVIDENCE) {
      const root = stage(`append-${basename(rel)}`);
      const freeze = buildFreezeRecord({ root, paths: REQUIRED_COVERED });
      appendFileSync(join(root, rel), '\n');
      assert.ok(coverageProblems({ freeze, root }).includes(`artifact changed since the freeze: ${rel}`), rel);
    }
  });
  test('truncating one byte from any evidence artefact after the freeze is refused', () => {
    for (const rel of EVIDENCE) {
      const root = stage(`truncate-${basename(rel)}`);
      const freeze = buildFreezeRecord({ root, paths: REQUIRED_COVERED });
      const bytes = readFileSync(join(root, rel));
      writeFileSync(join(root, rel), bytes.subarray(0, bytes.length - 1));
      assert.ok(coverageProblems({ freeze, root }).includes(`artifact changed since the freeze: ${rel}`), rel);
    }
  });
});

describe('a line-ending change with the same text, and a deletion, are refused', () => {
  test('a line-ending change alone, with the same text, is refused: the binding is to bytes', () => {
    for (const rel of EVIDENCE) {
      const root = stage(`crlf-${basename(rel)}`);
      const freeze = buildFreezeRecord({ root, paths: REQUIRED_COVERED });
      const text = readFileSync(join(root, rel), 'utf8');
      writeFileSync(join(root, rel), text.replace(/\n/g, '\r\n'));
      assert.equal(readFileSync(join(root, rel), 'utf8').replace(/\r\n/g, '\n'), text, 'the text changed, not only the bytes');
      assert.ok(coverageProblems({ freeze, root }).includes(`artifact changed since the freeze: ${rel}`), rel);
    }
  });
  test('deleting any evidence artefact after the freeze is refused', () => {
    for (const rel of EVIDENCE) {
      const root = stage(`delete-${basename(rel)}`);
      const freeze = buildFreezeRecord({ root, paths: REQUIRED_COVERED });
      rmSync(join(root, rel));
      assert.ok(coverageProblems({ freeze, root }).includes(`covered artifact missing: ${rel}`), rel);
    }
  });
});

describe('every covered artefact is bound to its bytes', () => {
  test('one appended byte to any covered artefact, of the whole boundary, is refused', () => {
    const root = stage('every-covered');
    const freeze = buildFreezeRecord({ root, paths: REQUIRED_COVERED });
    for (const rel of REQUIRED_COVERED) {
      const original = readFileSync(join(root, rel));
      writeFileSync(join(root, rel), Buffer.concat([original, Buffer.from('\n')]));
      assert.ok(coverageProblems({ freeze, root }).includes(`artifact changed since the freeze: ${rel}`), rel);
      writeFileSync(join(root, rel), original);
    }
  });
});

describe('the candidate is verified by its recorded digest and hashes, and is not itself covered', () => {
  test('the candidate file is not in the coverage list, because it carries the digest it would be checked against', () => {
    assert.equal(REQUIRED_COVERED.some((p) => basename(p) === 'freeze-candidate-real.json'), false);
  });
  test('a candidate whose covered digest is altered is refused', () => {
    const freeze = buildFreezeRecord({ root: S0_ROOT, paths: REQUIRED_COVERED });
    freeze.covered_digest = 'a'.repeat(64);
    assert.ok(coverageProblems({ freeze, root: S0_ROOT }).includes('freeze covered_digest does not match its covered hashes'));
  });
  test('a candidate whose recorded hash for an evidence artefact is altered is refused', () => {
    for (const rel of EVIDENCE) {
      const freeze = buildFreezeRecord({ root: S0_ROOT, paths: REQUIRED_COVERED });
      freeze.covered[rel] = 'b'.repeat(64);
      const problems = coverageProblems({ freeze, root: S0_ROOT });
      assert.ok(problems.includes(`artifact changed since the freeze: ${rel}`), rel);
      assert.ok(problems.includes('freeze covered_digest does not match its covered hashes'), rel);
    }
  });
});

describe('the production wrappers refuse even a fully authorised record', () => {
  let root;
  let freezePath;
  before(() => {
    root = stage('production');
    freezePath = join(scratch, 'authorised-freeze.json');
    writeFileSync(freezePath, `${JSON.stringify(authorisedRecord(root), null, 2)}\n`);
  });

  test('with no freeze file, the gate reports the missing record', () => {
    assert.deepEqual(checkFreezeGate({ freezePath: ABSENT, root }), ['freeze record missing: no approved freeze exists']);
  });
  test('a fully authorised file is refused by the production gate, because the pinned key is null', () => {
    const problems = checkFreezeGate({ freezePath, root, requiredState: EXEC, runId: RUN });
    assert.ok(problems.some((p) => UNAUTHORISED.test(p)), JSON.stringify(problems));
  });
  test('the live authorisation returns no authorisation for that file', () => {
    const result = authorizeLiveRun({ freezePath, root, runId: RUN });
    assert.equal(result.authorization, null);
    assert.equal(result.approvals, null);
    assert.ok(result.problems.some((p) => UNAUTHORISED.test(p)));
  });
  test('a malformed run identifier is refused before any file is read', () => {
    assert.deepEqual(authorizeLiveRun({ freezePath: ABSENT, root, runId: 'x' }), { problems: ['run identifier is malformed'], authorization: null, approvals: null });
  });
  test('a corrupt freeze file is refused as not valid JSON', () => {
    const corrupt = join(scratch, 'corrupt-freeze.json');
    writeFileSync(corrupt, '{ not json');
    assert.deepEqual(checkFreezeGate({ freezePath: corrupt, root }), ['freeze record is not valid JSON']);
  });
  test('a freeze file that is not an object is refused', () => {
    const list = join(scratch, 'list-freeze.json');
    writeFileSync(list, '[1]');
    assert.deepEqual(checkFreezeGate({ freezePath: list, root }), ['freeze record is not an object']);
  });
  test('the production wrappers accept no key parameter', () => {
    const src = readFileSync(join(HERE, 'real-gate.mjs'), 'utf8');
    for (const name of ['checkFreezeGate', 'authorizeLiveRun']) {
      const line = src.split('\n').find((l) => l.startsWith(`export function ${name}(`));
      assert.ok(line, `${name} is defined`);
      assert.equal(line.includes('publicKey'), false, `${name} takes no key`);
    }
  });
});

describe('pins and regeneration of the ground truth and the oracle', () => {
  test('the committed artifacts satisfy every pin and regenerate byte for byte', () => {
    assert.deepEqual(artifactPinProblems({ root: S0_ROOT }), []);
  });
  test('an altered manifest is refused by its pin and by regeneration', () => {
    const root = stage('manifest-altered');
    const manifest = join(root, MANIFEST_REL);
    writeFileSync(manifest, readFileSync(manifest, 'utf8').replace('      - app/services/brokers/registry.rb', '      - app/services/brokers/registry_v2.rb'));
    const problems = artifactPinProblems({ root });
    assert.ok(problems.includes('manifest does not hash to its pin'), JSON.stringify(problems));
    assert.ok(problems.some((p) => p.includes('does not regenerate byte for byte')), JSON.stringify(problems));
  });
  test('the oracle regenerates byte for byte from the base checkout',
    { skip: haveCheckout ? false : `base checkout not found at ${CHECKOUT}` }, () => {
      assert.deepEqual(oracleRegenerationProblems({ root: S0_ROOT }), []);
    });
});
