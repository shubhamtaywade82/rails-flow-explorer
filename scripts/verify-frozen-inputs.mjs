#!/usr/bin/env node
// Verifies every registered frozen input against the hash pinned in its freeze manifest. Exits 1 on any mismatch, missing
// or unreadable file, or malformed manifest. It only reads: it never regenerates, rescoring or rewrites frozen evidence.
import { REPO_ROOT, verifyFrozenInputs } from './frozen-inputs.mjs';

let report;
try {
  report = verifyFrozenInputs(REPO_ROOT);
} catch (err) {
  console.error(`frozen-input verification could not run: ${err.message}`);
  process.exitCode = 1;
}

if (report) {
  for (const r of report.results) {
    const manifest = r.manifest.split('/').pop();
    console.log(`${r.status.padEnd(10)} ${r.path}  [${manifest} ${r.section}]`);
  }
  const problems = report.results.filter((r) => r.status !== 'ok').length;
  console.log(`\n${report.results.length} frozen inputs checked, ${problems} problem(s)`);
  process.exitCode = report.ok ? 0 : 1;
}
