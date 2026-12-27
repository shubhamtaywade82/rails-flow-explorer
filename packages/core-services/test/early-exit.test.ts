import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";

/** A Ruby that is gone before it reads its script: the write to its stdin fails with EPIPE. */
class EarlyExit extends EventEmitter {
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  stdin = Object.assign(new EventEmitter(), {
    end: () => {
      setImmediate(() => {
        this.stdin.emit("error", Object.assign(new Error("write EPIPE"), { code: "EPIPE" }));
        this.emit("close", 1);
      });
    },
  });
  kill = () => true;
}

vi.mock("node:child_process", async (original) => ({
  ...(await original<typeof import("node:child_process")>()),
  spawn: () => new EarlyExit(),
}));

const { scanConstantReferences } = await import("../src/constantReferences/scan.js");
const { scanComplexity } = await import("../src/complexityAnalyzer.js");
const { scanTestQuality } = await import("../src/testQualityScanner.js");
const { scanRubyGraph } = await import("../src/rubyGraphBuilder.js");

describe("a Ruby process that exits before it reads its script", () => {
  // Without a handler the pipe error is uncaught, which ends the server and fails this run.
  it.each<[string, () => Promise<{ status: string }>]>([
    ["constant references", () => scanConstantReferences("/app", ["Budget"])],
    ["complexity", () => scanComplexity("/app")],
    ["test quality", () => scanTestQuality("/app")],
    ["Ruby graph", () => scanRubyGraph("/app")],
  ])("%s: reports a failed scan and does not take the server down", async (_name, scan) => {
    expect((await scan()).status).toBe("failed");
  });
});
