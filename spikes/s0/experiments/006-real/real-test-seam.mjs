// TEST-ONLY SEAM. Nothing in this file is reachable from a production entry point; a static test proves that no production
// module imports it. It exists so the suites can exercise plan behaviour and scoring with a fake server and an in-memory key.
//
// Limits, enforced here and by the scorer:
//   - runPlanWithTestTransport refuses the real rails-ai-context command, by name and by basename. It never claims a
//     consumption, never checks an authorization, and never reads the ledger.
//   - scoreWithTestAuthority takes a verifying key as a parameter, but a key that is not the pinned key can never produce a
//     trusted result (evaluateRawDir, isPinnedKey). Its output is diagnostic only. Nothing here generates, pins or persists a
//     key; the suites generate keys in memory (real-fixtures.mjs), and no key outlives the process.
import { basename, join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { startStdioServer } from './real-stdio.mjs';
import { newRunStatus, runPlanOverTransport } from './real-execution.mjs';
import { BASE } from './real-base.mjs';
import { S0_ROOT } from './real-gate.mjs';
import { evaluateRawDir } from './real-score-core.mjs';

const REFUSED = new Set([BASE.gem, basename(BASE.gem)]);

// Runs the planned calls against a test transport. The command must not be the real server.
export async function runPlanWithTestTransport({ rawDir, groundTruth, serverSpec, bootWaitMs = 30000, callTimeoutMs = 60000 }) {
  if (!serverSpec || typeof serverSpec.command !== 'string' || !Array.isArray(serverSpec.args)) {
    throw new TypeError('the test transport needs a command and its arguments');
  }
  if (REFUSED.has(serverSpec.command) || REFUSED.has(basename(serverSpec.command))) {
    throw new Error('refused: the test transport will not run the real rails-ai-context command');
  }
  const status = newRunStatus(groundTruth);
  const server = startStdioServer({ ...serverSpec, stderrPath: join(rawDir, 'server-stderr.log') });
  try {
    await runPlanOverTransport({ server, groundTruth, rawDir, status, bootWaitMs, callTimeoutMs });
  } finally {
    await server.stop();
    writeFileSync(join(rawDir, 'run-status.json'), `${JSON.stringify(status, null, 2)}\n`);
  }
  return status;
}

// Scores a raw directory with a freeze result supplied in memory and a key supplied by the caller. The result is never trusted
// unless the key is the pinned key, so with a test key it is diagnostic only.
export function scoreWithTestAuthority({ rawDir, freezeLoad, publicKeyPem, root = S0_ROOT }) {
  return evaluateRawDir({ rawDir, root, freezeLoad, publicKeyPem });
}
