import { writeFile } from "node:fs/promises";
import {
  CacheStore,
  RepoService,
  buildQualityGateBaseline,
  serializeQualityGateBaseline,
  type QualityGateReport,
} from "@rails-flow-explorer/core-services";
import { exploreRailsFeature } from "@rails-flow-explorer/mcp-adapters";
import { type RuntimeConfig } from "./config.js";
import { parseQualityGateOptions, type QualityGateCliOptions } from "./qualityGateCli.js";

export type VerifyPatchCliOptions = QualityGateCliOptions;

export function parseVerifyPatchOptions(
  argv: readonly string[],
  runtime: RuntimeConfig,
  cwd: string,
): VerifyPatchCliOptions {
  return parseQualityGateOptions(argv, runtime, cwd);
}

function renderVerdictMarkdown(verdict: Record<string, unknown>): string {
  return `## RFE Patch Verification\n\n**${verdict.passed ? "Passed" : "Failed"}**\n\n- Changed files: ${Array.isArray(verdict.changedFiles) ? verdict.changedFiles.length : 0}\n- Quality gate: ${verdict.qualityGate && typeof verdict.qualityGate === "object" && verdict.qualityGate !== null ? (verdict.qualityGate as { passed?: boolean }).passed : "n/a"}\n`;
}

export async function runVerifyPatchCli(
  options: VerifyPatchCliOptions,
  env: NodeJS.ProcessEnv = process.env,
): Promise<number> {
  const cache = new CacheStore(options.dbPath);
  try {
    const repoService = new RepoService(cache, ({ repository, revision, query, readSource }) =>
      exploreRailsFeature({ repository, revision, query, readSource, timeoutMs: options.timeoutMs }),
    );
    const repo = await repoService.registerRepo(options.repoPath);
    const changed = options.changed ?? ((options.changedFiles?.length ?? 0) === 0);
    const scope = {
      ...(changed ? { changed: true } : {}),
      ...(options.base ? { base: options.base } : {}),
      ...(options.changedFiles ? { files: options.changedFiles } : {}),
      ...(options.baselinePath ? { baselinePath: options.baselinePath } : {}),
      ...(options.ratchet ? { ratchet: true } : {}),
      ...(options.ratchetStrict ? { ratchetStrict: true } : {}),
    };
    const qualityGate: QualityGateReport = await repoService.runQualityGateScoped(repo.id, {
      ...(options.configPath ? { configPath: options.configPath } : {}),
      ...(Object.keys(scope).length > 0 ? { scope } : {}),
    });

    const config = (await (async () => {
      const { loadConfig } = await import("@rails-flow-explorer/core-services");
      return loadConfig(options.repoPath, options.configPath);
    })()) as { testsEnabled?: boolean; coverageEnabled?: boolean; zeitwerkEnabled?: boolean; migrationsEnabled?: boolean };
    const railsEnabled = Boolean(config.testsEnabled || config.coverageEnabled || config.zeitwerkEnabled || config.migrationsEnabled);
    const railsChecks = railsEnabled ? await repoService.analyzeRailsChecks(repo.id, options.configPath) : undefined;

    const railsPassed = railsChecks
      ? Object.values(railsChecks).every((check) => check.status === "ok" && check.findings.length === 0)
      : true;
    const passed = qualityGate.passed && railsPassed;

    const verdict = {
      schemaVersion: "1.0",
      repository: repo.id,
      revision: repo.revision,
      generatedAt: new Date().toISOString(),
      passed,
      exitCode: passed || options.allowFailures ? 0 : 1,
      changedFiles: qualityGate.scope?.files ?? [],
      qualityGate,
      ...(railsChecks ? { railsChecks } : {}),
      ...(qualityGate.baseline ? { baseline: qualityGate.baseline } : {}),
    };

    const serialized = `${JSON.stringify(verdict, null, 2)}\n`;
    if (options.outputPath) {
      await writeFile(options.outputPath, serialized, "utf8");
      process.stdout.write(`RFE patch verification: ${passed ? "passed" : "failed"}\nReport written to ${options.outputPath}\n`);
    } else {
      process.stdout.write(serialized);
    }
    if (options.markdownOutput) {
      await writeFile(options.markdownOutput, renderVerdictMarkdown(verdict), "utf8");
    }
    if (options.baselineWrite) {
      const full = qualityGate;
      await writeFile(options.baselineWrite, serializeQualityGateBaseline(buildQualityGateBaseline(full, repo.revision)), "utf8");
    }
    const markdown = renderVerdictMarkdown(verdict);
    await (async () => {
      const summaryPath = env.GITHUB_STEP_SUMMARY;
      if (!summaryPath) return;
      const { appendFile } = await import("node:fs/promises");
      await appendFile(summaryPath, markdown, "utf8").catch(() => undefined);
    })();

    return passed || options.allowFailures ? 0 : 1;
  } catch (err) {
    process.stderr.write(`rfe-mcp verify-patch: ${err instanceof Error ? err.message : String(err)}\n`);
    return options.allowFailures ? 0 : 1;
  } finally {
    cache.close();
  }
}
