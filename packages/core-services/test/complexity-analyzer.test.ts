import { beforeEach, describe, expect, it, vi } from "vitest";
import { scanComplexity } from "../src/complexityAnalyzer.js";

vi.mock("node:child_process", () => ({
  spawn: vi.fn(),
}));

import { spawn } from "node:child_process";

type Handler = (...args: unknown[]) => void;

function makeMockChild() {
  const handlers: Record<string, Handler[]> = {};
  const mockChild = {
    stdout: { on: (event: string, cb: Handler) => { (handlers[`stdout:${event}`] ??= []).push(cb); } },
    stderr: { on: (event: string, cb: Handler) => { (handlers[`stderr:${event}`] ??= []).push(cb); } },
    stdin: { end: vi.fn(), on: vi.fn() },
    on: (event: string, cb: Handler) => { (handlers[event] ??= []).push(cb); },
    kill: vi.fn(),
  };
  return { mockChild, handlers };
}

function emit(handlers: Record<string, Handler[]>, key: string, ...args: unknown[]) {
  for (const cb of handlers[key] ?? []) cb(...args);
}

describe("scanComplexity", () => {
  beforeEach(() => {
    vi.mocked(spawn).mockReset();
  });

  it("returns ok with parsed files on successful scan", async () => {
    const { mockChild, handlers } = makeMockChild();
    vi.mocked(spawn).mockReturnValue(mockChild as never);

    const promise = scanComplexity("/tmp/testrepo");

    const payload = { files: { "lib/foo.rb": { classes: { Foo: { lines: 10, methods: { bar: { lines: 5, cyclomatic: 2, parameters: 1, nesting: 1, assignments: 0 } }, instanceVariables: 0 } } } } };
    emit(handlers, "stdout:data", Buffer.from(JSON.stringify(payload)));
    emit(handlers, "close", 0);

    const result = await promise;
    expect(result.status).toBe("ok");
    expect(result.files["lib/foo.rb"].classes.Foo.methods.bar.cyclomatic).toBe(2);
  });

  it("returns failed on non-zero exit", async () => {
    const { mockChild, handlers } = makeMockChild();
    vi.mocked(spawn).mockReturnValue(mockChild as never);

    const promise = scanComplexity("/tmp/testrepo");
    emit(handlers, "stderr:data", Buffer.from("syntax error"));
    emit(handlers, "close", 1);

    const result = await promise;
    expect(result.status).toBe("failed");
    expect(result.reason).toContain("syntax error");
  });

  it("returns unavailable when ruby is not runnable", async () => {
    const { mockChild, handlers } = makeMockChild();
    vi.mocked(spawn).mockReturnValue(mockChild as never);

    const promise = scanComplexity("/tmp/testrepo");
    emit(handlers, "error", new Error("spawn ruby ENOENT"));

    const result = await promise;
    expect(result.status).toBe("unavailable");
    expect(result.reason).toContain("ENOENT");
  });
});