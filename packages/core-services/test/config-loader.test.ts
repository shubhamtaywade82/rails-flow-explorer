import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, isExcludedPath, loadConfig } from "../src/configLoader.js";

describe("loadConfig", () => {
  let repoRoot: string;

  beforeEach(async () => {
    repoRoot = await mkdtemp(path.join(os.tmpdir(), "rfe-config-"));
  });

  afterEach(async () => {
    await rm(repoRoot, { recursive: true, force: true });
  });

  it("returns defaults when no config file exists", async () => {
    await expect(loadConfig(repoRoot)).resolves.toEqual(DEFAULT_CONFIG);
  });

  it("loads snake_case and list values from .rfe.yml", async () => {
    await writeFile(
      path.join(repoRoot, ".rfe.yml"),
      [
        "quality:",
        "  max_method_lines: 12",
        "  max_cyclomatic: 5",
        "  max_coupling_afferent: 8",
        "  forbidden_patterns:",
        "    - service_object",
        "    - callback",
        "  fail_on_error: false",
      ].join("\n"),
    );
    const config = await loadConfig(repoRoot);
    expect(config).toMatchObject({
      maxMethodLines: 12,
      maxCyclomatic: 5,
      maxCouplingAfferent: 8,
      forbiddenPatterns: ["service_object", "callback"],
      failOnError: false,
      maxClassLines: DEFAULT_CONFIG.maxClassLines,
    });
  });

  it("loads max_params as an alias for max_parameters", async () => {
    await writeFile(path.join(repoRoot, ".rfe.yml"), "quality:\n  max_params: 2\n");
    const config = await loadConfig(repoRoot);
    expect(config.maxParameters).toBe(2);
  });

  it("loads camelCase values from .rfe.json", async () => {
    await writeFile(
      path.join(repoRoot, ".rfe.json"),
      JSON.stringify({ quality: { maxNesting: 2, excludedPaths: ["generated/"] } }),
    );
    const config = await loadConfig(repoRoot);
    expect(config.maxNesting).toBe(2);
    expect(config.excludedPaths).toEqual(["generated/"]);
  });

  it("loads an explicit config path inside the repository", async () => {
    await mkdir(path.join(repoRoot, "config"), { recursive: true });
    await writeFile(path.join(repoRoot, "config/rfe.yml"), "quality:\n  max_parameters: 3\n");
    const config = await loadConfig(repoRoot, "config/rfe.yml");
    expect(config.maxParameters).toBe(3);
  });

  it("rejects config paths that escape the repository root", async () => {
    await expect(loadConfig(repoRoot, "../outside.yml")).rejects.toThrow(/inside the repository root/);
    await expect(loadConfig(repoRoot, "/etc/passwd")).rejects.toThrow(/inside the repository root/);
  });

  it("throws for an explicit config path that cannot be read", async () => {
    await expect(loadConfig(repoRoot, "missing.yml")).rejects.toThrow(/Unable to read RFE config/);
  });

  it("matches excluded_paths prefixes, nested directories, and globs", () => {
    expect(isExcludedPath("vendor/bundle/x.rb", ["vendor/"])).toBe(true);
    expect(isExcludedPath("engines/a/vendor/x.rb", ["vendor/"])).toBe(true);
    expect(isExcludedPath("app/generated/foo.rb", ["generated/"])).toBe(true);
    expect(isExcludedPath("app/generated_helpers/foo.rb", ["generated/"])).toBe(false);
    expect(isExcludedPath("app/generated/foo.rb", ["app/generated/"])).toBe(true);
    expect(isExcludedPath("app/models/order.rb", ["**/*.generated.rb"])).toBe(false);
    expect(isExcludedPath("app/models/order.generated.rb", ["**/*.generated.rb"])).toBe(true);
    expect(isExcludedPath("app/models/order.rb", ["app/models/order.rb"])).toBe(true);
  });
});
