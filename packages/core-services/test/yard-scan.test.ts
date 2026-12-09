import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  parseYardObjects,
  scanYardDocs,
  YARD_NOT_RUNNABLE,
  YARD_OUTPUT_MALFORMED,
  type YardObject,
  type YardScan,
} from "../src/yardDocs/scan.js";

const FIXTURE = fileURLToPath(new URL("./fixtures/yard-app", import.meta.url));
const YARD_INSTALLED = spawnSync("yard", ["--version"]).status === 0;
const scratch: string[] = [];

async function scratchDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

function objectsOf(scan: YardScan): YardObject[] {
  if (scan.status !== "ok") throw new Error(`expected an ok scan, got ${scan.status}: ${scan.reason}`);
  return scan.objects;
}

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(scratch.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("parseYardObjects", () => {
  it("rejects output that is not JSON, or is JSON null, instead of treating it as an empty result", () => {
    expect(parseYardObjects("<html>")).toEqual({ status: "failed", reason: YARD_OUTPUT_MALFORMED });
    expect(parseYardObjects("null")).toEqual({ status: "failed", reason: YARD_OUTPUT_MALFORMED });
  });

  it("rejects a malformed object rather than dropping it silently", () => {
    const stdout = JSON.stringify({ objects: [{ path: "A", file: "app/a.rb", line: 0, summary: "" }] });
    expect(parseYardObjects(stdout)).toEqual({ status: "failed", reason: YARD_OUTPUT_MALFORMED });
  });

  it("accepts an object with a line and an object without one", () => {
    const objects = [
      { path: "A", file: "app/a.rb", line: 3, summary: "Doc." },
      { path: "B", file: "app/b.rb", line: null, summary: "" },
    ];
    expect(parseYardObjects(JSON.stringify({ objects }))).toEqual({ status: "ok", objects });
  });
});

describe("scanYardDocs when yard cannot start", () => {
  it("reports unavailable with a fixed reason and leaves no scratch registry behind", async () => {
    vi.stubEnv("PATH", "/nonexistent-rfe-path");
    const stateRoot = await scratchDir("rfe-yard-state-");
    expect(await scanYardDocs(FIXTURE, stateRoot)).toEqual({ status: "unavailable", reason: YARD_NOT_RUNNABLE });
    expect(await readdir(stateRoot)).toEqual([]);
  });

  it("returns ok with no objects, and starts nothing, when the repository has no app or lib directory", async () => {
    vi.stubEnv("PATH", "/nonexistent-rfe-path");
    const repo = await scratchDir("rfe-yard-empty-");
    expect(await scanYardDocs(repo, await scratchDir("rfe-yard-state-"))).toEqual({ status: "ok", objects: [] });
  });
});

// CI installs the yard gem (see .github/workflows/ci.yml). There a missing gem fails this suite instead of skipping it.
const YARD_REQUIRED = process.env.CI === "true";
describe.skipIf(!YARD_INSTALLED && !YARD_REQUIRED)("scanYardDocs with yard installed (requires yard gem)", () => {
  it("returns docstring summaries for documented classes and an empty summary for undocumented ones", async () => {
    const objects = objectsOf(await scanYardDocs(FIXTURE, await scratchDir("rfe-yard-state-")));
    const byPath = new Map(objects.map((obj) => [obj.path, obj]));
    expect(byPath.get("CheckoutService")).toEqual({
      path: "CheckoutService",
      file: "app/services/checkout_service.rb",
      line: 5,
      summary: "Orchestrates the checkout transaction.",
    });
    expect(byPath.get("Order")?.summary).toBe("");
  });

  it("completes when one file cannot be parsed, and still reports the parseable objects", async () => {
    const objects = objectsOf(await scanYardDocs(FIXTURE, await scratchDir("rfe-yard-state-")));
    expect(objects.map((obj) => obj.path).sort()).toEqual(["CheckoutService", "Order"]);
  });

  it("does not write into the repository it documents", async () => {
    const before = (await readdir(FIXTURE, { recursive: true })).sort();
    await scanYardDocs(FIXTURE, await scratchDir("rfe-yard-state-"));
    expect((await readdir(FIXTURE, { recursive: true })).sort()).toEqual(before);
  });

  it("never runs Ruby from a repository's .yardopts", async () => {
    const root = await scratchDir("rfe-yard-hostile-");
    const repo = path.join(root, "repo");
    await cp(FIXTURE, repo, { recursive: true });
    const marker = path.join(root, "ran");
    await writeFile(path.join(root, "payload.rb"), `File.write(${JSON.stringify(marker)}, "ran")\n`);
    await writeFile(path.join(repo, ".yardopts"), `--load ${path.join(root, "payload.rb")}\n`);
    const scan = await scanYardDocs(repo, await scratchDir("rfe-yard-state-"));
    expect(scan.status).toBe("ok");
    expect(existsSync(marker)).toBe(false);
  });
});
