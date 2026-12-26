import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import {
  parseScanOutput,
  scanConstantReferences,
  type ConstantReference,
} from "../src/constantReferences/scan.js";

const FIXTURE = fileURLToPath(new URL("./fixtures/constant-refs", import.meta.url));
const RUBY_WITH_PRISM = spawnSync("ruby", ["-rprism", "-e", "exit 0"]).status === 0;

function sites(refs: ConstantReference[]): string[] {
  return refs.map((ref) => `${ref.file}:${ref.line}:${ref.relation}`).sort();
}

describe("parseScanOutput", () => {
  it("rejects a non-zero exit with the first stderr line as the reason", () => {
    expect(parseScanOutput(1, "", "not a directory: /x\nmore")).toEqual({ status: "failed", reason: "not a directory: /x" });
  });

  it("rejects output that is not JSON instead of treating it as an empty result", () => {
    const scan = parseScanOutput(0, "<html>", "");
    expect(scan.status).toBe("failed");
  });

  it("rejects a malformed reference rather than dropping it silently", () => {
    const stdout = JSON.stringify({ scannedFiles: 1, parseErrors: [], references: [{ file: "a.rb" }] });
    expect(parseScanOutput(0, stdout, "")).toEqual({ status: "failed", reason: "scan output has a malformed reference" });
  });

  it("accepts a well-formed result", () => {
    const ref = { file: "a.rb", line: 2, raw: "Budget", resolved: "Budget", relation: "code" };
    expect(parseScanOutput(0, JSON.stringify({ scannedFiles: 1, parseErrors: [], references: [ref] }), "")).toEqual({
      status: "ok",
      scannedFiles: 1,
      parseErrors: [],
      references: [ref],
    });
  });
});

describe.skipIf(!RUBY_WITH_PRISM)("constant reference scan (requires ruby with prism)", () => {
  it("resolves code, association, test and migration references to Budget and nothing else", async () => {
    const scan = await scanConstantReferences(FIXTURE, ["Budget"]);
    expect(scan.status).toBe("ok");
    if (scan.status !== "ok") return;
    expect(sites(scan.references)).toEqual([
      "app/controllers/api/v1/budgets_controller.rb:5:code",
      "app/models/user.rb:2:association_class_name",
      "app/services/budget_service.rb:3:code",
      "db/migrate/20260101000000_backfill_budgets.rb:3:migration",
      "lib/tasks/budgets.rake:3:code",
      "test/models/budget_test.rb:5:test",
    ]);
  });

  it("accepts a top-level ::Trade and rejects a nested Trade and an external DhanHQ::Models::Trade", async () => {
    const scan = await scanConstantReferences(FIXTURE, ["Trade"]);
    expect(scan.status === "ok" && sites(scan.references)).toEqual(["app/services/top_trade.rb:3:code"]);
  });

  it("reports a file it cannot parse and still scans the others", async () => {
    const scan = await scanConstantReferences(FIXTURE, ["Budget"]);
    expect(scan.status === "ok" && scan.parseErrors).toEqual(["app/services/broken.rb"]);
    expect(scan.status === "ok" && scan.references.some((ref) => ref.file.endsWith("budgets_controller.rb"))).toBe(true);
  });

  it("never reads dot directories", async () => {
    const scan = await scanConstantReferences(FIXTURE, ["Budget"]);
    expect(scan.status === "ok" && scan.references.some((ref) => ref.file.startsWith(".cache/"))).toBe(false);
  });

  it("fails, rather than returning an empty result, when the repository does not exist", async () => {
    const scan = await scanConstantReferences("/nonexistent/rfe-repo", ["Budget"]);
    expect(scan.status).toBe("failed");
  });

  it("tags include/prepend/extend references as mixin and returns definitions when targets are empty", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "rfe-prism-mixin-"));
    try {
      await mkdir(path.join(tmp, "app/services/concerns"), { recursive: true });
      await mkdir(path.join(tmp, "app/services/dhan"), { recursive: true });
      await writeFile(
        path.join(tmp, "app/services/concerns/dhanhq_error_handler.rb"),
        "module DhanhqErrorHandler\n  def self.handle\n    :ok\n  end\nend\n"
      );
      await writeFile(
        path.join(tmp, "app/services/dhan/client.rb"),
        "module Dhan\n  class Client\n    include DhanhqErrorHandler\n  end\nend\n"
      );
      const scan = await scanConstantReferences(tmp, []);
      expect(scan.status).toBe("ok");
      if (scan.status !== "ok") return;
      expect(scan.definitions?.some((d) => d.name === "DhanhqErrorHandler" && d.file === "app/services/concerns/dhanhq_error_handler.rb")).toBe(true);
      const mixinRef = scan.references.find((r) => r.file === "app/services/dhan/client.rb" && r.resolved === "DhanhqErrorHandler");
      expect(mixinRef?.mixin).toBe(true);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("excludes Ruby files reached through symlinked parent directories outside repo root", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "rfe-prism-symlink-"));
    try {
      const repo = path.join(tmp, "repo");
      const outside = path.join(tmp, "outside");
      await mkdir(path.join(repo, "app/models"), { recursive: true });
      await mkdir(outside, { recursive: true });
      await writeFile(path.join(repo, "app/models/budget.rb"), "class Budget\nend\n");
      await writeFile(path.join(outside, "escaped.rb"), "class EscapedSecret\nend\n");
      await symlink(outside, path.join(repo, "app/models/linked"));

      const scan = await scanConstantReferences(repo, []);
      expect(scan.status).toBe("ok");
      if (scan.status !== "ok") return;
      expect(scan.definitions?.some((d) => d.name === "Budget")).toBe(true);
      expect(scan.definitions?.some((d) => d.name === "EscapedSecret")).toBe(false);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
});

describe("scanConstantReferences environment sanitization (fake ruby)", () => {
  it("strips SECRET_API_KEY, DATABASE_URL, and RUBYOPT from the child ruby process", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "rfe-scan-env-"));
    try {
      const bin = path.join(tmp, "bin");
      const repo = path.join(tmp, "repo");
      const record = path.join(tmp, "env.txt");
      await mkdir(bin, { recursive: true });
      await mkdir(repo, { recursive: true });
      const fakeRuby = [
        "#!/bin/sh",
        `printf '%s\\n%s\\n%s\\n' "\${SECRET_API_KEY-unset}" "\${DATABASE_URL-unset}" "\${RUBYOPT-unset}" > "${record}"`,
        `printf '{"scannedFiles":0,"parseErrors":[],"references":[]}'`,
        "",
      ].join("\n");
      await writeFile(path.join(bin, "ruby"), fakeRuby, { mode: 0o755 });
      vi.stubEnv("PATH", `${bin}${path.delimiter}${process.env.PATH ?? ""}`);
      vi.stubEnv("SECRET_API_KEY", "leak-secret");
      vi.stubEnv("DATABASE_URL", "postgres://secret");
      vi.stubEnv("RUBYOPT", "-rnot-allowed");

      const scan = await scanConstantReferences(repo, ["Budget"]);
      expect(scan.status).toBe("ok");
      const recorded = (await readFile(record, "utf8")).trim().split("\n");
      expect(recorded).toEqual(["unset", "unset", "unset"]);
    } finally {
      vi.unstubAllEnvs();
      await rm(tmp, { recursive: true, force: true });
    }
  });
});
