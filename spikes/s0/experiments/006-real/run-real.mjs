#!/usr/bin/env node
// The live CLI. It is a thin wrapper around executeLive (real-live.mjs) and exports nothing. It cannot inject a gate, a server
// specification or a key, because it has no parameters beyond the command-line arguments.
//
// Usage (not authorised in this revision; see approval-register.md):
//   node run-real.mjs --run --run-id <id> --raw <absolute new directory under captures/raw> --ledger <absolute path outside the repo>
// Exit codes: 0 complete run; 2 run stopped by a server or runtime rule; 3 arguments refused; 4 authorization, identity or
// preflight refused, before any process started.
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { executeLive } from './real-live.mjs';

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  executeLive(process.argv.slice(2))
    .then((status) => {
      console.log(JSON.stringify({ stop: status.stop, stop_detail: status.stop_detail ?? null, calls_planned: status.calls_planned, calls_made: status.calls_made }, null, 2));
      if (status.stop === 'arguments') process.exitCode = 3;
      else if (status.refused) process.exitCode = 4;
      else process.exitCode = status.stop === null && status.calls_made === status.calls_planned ? 0 : 2;
    })
    .catch((err) => {
      console.error(`refused: ${err.message}`);
      process.exitCode = 4;
    });
}
