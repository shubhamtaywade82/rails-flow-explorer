// E-REAL stdio transport: newline-delimited JSON-RPC 2.0 over a child process. Shared by the E-REAL runner and the
// fake-server end-to-end test. The base preflight (preflight-real-base.mjs) keeps its own copy: its evidence is frozen.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { createWriteStream } from 'node:fs';

const STOP_GRACE_MS = 10000;

export function startStdioServer({ command, args, cwd, env, stderrPath }) {
  const child = spawn(command, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
  child.stdin.on('error', () => { /* a write after the child exited is reported by the pending request, not here */ });
  const sink = createWriteStream(stderrPath);
  const stderr = [];
  createInterface({ input: child.stderr }).on('line', (line) => { stderr.push(line); sink.write(`${line}\n`); });
  const pending = new Map();
  let nextId = 1;
  createInterface({ input: child.stdout }).on('line', (line) => {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (msg.id !== undefined && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  });
  const request = (method, params, timeoutMs) => new Promise((done, fail) => {
    const id = nextId++;
    const timer = setTimeout(() => { pending.delete(id); fail(new Error(`timeout ${method} after ${timeoutMs}ms`)); }, timeoutMs);
    pending.set(id, (msg) => { clearTimeout(timer); done(msg); });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
  const notify = (method, params) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
  const stop = () => new Promise((done) => {
    const finish = () => { sink.end(); done(); };
    if (child.exitCode !== null || child.signalCode !== null) return finish();
    child.once('exit', finish);
    child.kill('SIGTERM');
    setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* already exited */ } finish(); }, STOP_GRACE_MS).unref();
  });
  return { child, stderr, request, notify, stop };
}
