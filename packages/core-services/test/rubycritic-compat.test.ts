import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { normalizeRubyCriticReport } from "../src/rubyCritic/index.js";

const scratch: string[] = [];

function rubycriticAvailable(): boolean {
  try {
    execFileSync("rubycritic", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

afterEach(async () => {
  await Promise.all(scratch.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("RubyCritic 5.0.0 compatibility", () => {
  it.skipIf(!rubycriticAvailable())("normalizes a real RubyCritic 5.0.0 JSON report", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "rfe-rubycritic-compat-"));
    scratch.push(root);
    const repo = path.join(root, "repo");
    const output = path.join(root, "report");
    await mkdir(path.join(repo, "app/models"), { recursive: true });
    await writeFile(path.join(repo, "app/models/order.rb"), "class Order\n  def total(a, b, c, d, e)\n    a + b + c + d + e\n  end\nend\n");
    execFileSync("git", ["init"], { cwd: repo, stdio: "ignore" });
    execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: repo, stdio: "ignore" });
    execFileSync("git", ["config", "user.name", "Test"], { cwd: repo, stdio: "ignore" });
    execFileSync("git", ["add", "."], { cwd: repo, stdio: "ignore" });
    execFileSync("git", ["commit", "-m", "init"], { cwd: repo, stdio: "ignore" });

    execFileSync("rubycritic", ["--no-browser", "--format", "json", "--path", output, "."], {
      cwd: repo,
      stdio: "ignore",
    });

    const analysis = normalizeRubyCriticReport(
      JSON.parse(await (await import("node:fs/promises")).readFile(path.join(output, "report.json"), "utf8")),
      { repoRoot: repo, analyzedRevision: "compat-revision" },
    );
    expect(analysis.status).toBe("ok");
    if (analysis.status !== "ok") throw new Error("expected ok");
    expect(analysis.version).toBe("5.0.0");
    expect(analysis.files.length).toBeGreaterThan(0);
    expect(analysis.files.every((file) => file.path.startsWith("app/"))).toBe(true);
    expect(analysis.summary.filesAnalyzed).toBe(analysis.files.length);
  }, 30000);
});
