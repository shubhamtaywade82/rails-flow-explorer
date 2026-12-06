#!/usr/bin/env node
// E-LEX preflight (protocol v1.1 section 2.3). Run before the first call; writes the result and exits 2 on failure.
// Usage: node preflight-lexical.mjs <fixture-worktree> <out-json>
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REVISION, fixturePasses, fixtureState } from './lib-lexical.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const sha256File = (file) => createHash('sha256').update(readFileSync(join(here, file))).digest('hex');
const readJson = (file) => JSON.parse(readFileSync(join(here, file), 'utf8'));

// Every input recorded in freeze.json must still hash to its frozen value.
function frozenInputsIntact() {
  const { frozen_inputs_sha256: frozen } = readJson('freeze.json');
  return Object.entries(frozen).every(([file, sha]) => sha256File(file) === sha);
}

function fixtureChecksPass() {
  const gates = readJson('fixture-checks.json');
  return gates.all_targets_exist === true
    && gates.manifest_targets_consistent === true
    && gates.gt_lx_01_note_file_must_not_contain_generate.passes === true;
}

const [worktree, out] = process.argv.slice(2);
const state = fixtureState(worktree);
const checks = {
  frozen_inputs_intact: frozenInputsIntact(),
  fixture_checks_pass: fixtureChecksPass(),
  fixture_clean: fixturePasses(state),
  head_is_revision: state.head === REVISION,
};
const passed = Object.values(checks).every(Boolean);
writeFileSync(out, `${JSON.stringify({ revision: REVISION, checks, state, passed }, null, 2)}\n`);
console.log(`lexical preflight passed: ${passed}`);
process.exitCode = passed ? 0 : 2;
