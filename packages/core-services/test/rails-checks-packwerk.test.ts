import { chmod, mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runPackwerk } from "../src/railsChecks/packwerk.js";

const scratch: string[] = [];
afterEach(async () => {
  await Promise.all(scratch.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function fakePackwerk(root: string, script: string): Promise<string> {
  const bin = path.join(root, "bin");
  await mkdir(bin, { recursive: true });
  const file = path.join(bin, "packwerk");
  await writeFile(file, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
  await chmod(file, 0o755);
  return file;
}

describe("rails checks packwerk", () => {
  it("runs Packwerk and reports a successful check", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "rfe-packwerk-"));
    scratch.push(root);
    const repo = path.join(root, "repo");
    await mkdir(repo, { recursive: true });
    await writeFile(path.join(repo, "packwerk.yml"), "exclude:\n  - tmp/**/*\n");
    await fakePackwerk(root, 'if [ "$1" = "validate" ]; then echo "Validation successful"; exit 0; fi\necho "No offenses detected"; echo "0 offenses detected"; exit 0');
    const report = await runPackwerk({
      repoRoot: repo,
      analyzedRevision: "rev-1",
      enabled: true,
      required: false,
      executable: path.join(root, "bin", "packwerk"),
      timeoutMs: 10000,
      excludedPaths: [],
    });
    expect(report.status).toBe("ok");
    expect(report.findings).toHaveLength(0);
  });

  it("reports unavailable when config is missing", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "rfe-packwerk-missing-"));
    scratch.push(root);
    const repo = path.join(root, "repo");
    await mkdir(repo, { recursive: true });
    const report = await runPackwerk({
      repoRoot: repo,
      analyzedRevision: "rev-1",
      enabled: true,
      required: false,
      executable: "packwerk",
      timeoutMs: 10000,
      excludedPaths: [],
    });
    expect(report.status).toBe("unavailable");
  });
});
