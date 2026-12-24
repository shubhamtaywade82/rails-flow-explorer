#!/usr/bin/env node
// Production scorer. scoreRawDir is the only public scoring entry point. It always checks the freeze at the FROZEN state against
// the pinned key, loads the artifacts itself from their covered paths, and takes no caller-supplied key, boundary, ground truth,
// matrix or oracle. With the pinned key null, it never returns a trusted GO or NO_GO: it returns INCONCLUSIVE, and any numbers
// are marked untrusted.
//
// CLI: node run-score-real.mjs --raw <absolute existing directory> --out <absolute new file>
import { existsSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { AUTHORIZATION_PUBLIC_KEY_PEM } from './real-pins.mjs';
import { FREEZE_PATH, S0_ROOT, readFreezeFile } from './real-gate.mjs';
import { evaluateRawDir } from './real-score-core.mjs';

export function scoreRawDir({ rawDir, freezePath = FREEZE_PATH }) {
  if (typeof rawDir !== 'string' || !rawDir) throw new TypeError('rawDir is required');
  return evaluateRawDir({
    rawDir: resolve(rawDir),
    root: S0_ROOT,
    freezeLoad: readFreezeFile(freezePath),
    publicKeyPem: AUTHORIZATION_PUBLIC_KEY_PEM,
  });
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const value = (flag) => {
    const index = process.argv.indexOf(flag);
    const v = index < 0 ? undefined : process.argv[index + 1];
    return typeof v === 'string' && !v.startsWith('--') ? v : null;
  };
  const rawDir = value('--raw');
  const out = value('--out');
  if (!rawDir || !isAbsolute(rawDir) || !existsSync(rawDir) || !statSync(rawDir).isDirectory()) {
    console.error('refused: --raw must be an existing absolute directory');
    process.exitCode = 2;
  } else if (!out || !isAbsolute(out) || existsSync(out)) {
    console.error('refused: --out must be a new absolute file path');
    process.exitCode = 2;
  } else {
    const evidence = scoreRawDir({ rawDir });
    const temp = `${out}.tmp`;
    writeFileSync(temp, `${JSON.stringify(evidence, null, 2)}\n`, { flag: 'wx' });
    renameSync(temp, out);
    console.log(JSON.stringify({ verdict: evidence.verdict, trusted: evidence.trusted, reason: evidence.reason ?? null, boundary: evidence.boundary.problems }, null, 2));
  }
}
