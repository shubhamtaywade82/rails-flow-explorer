import { execFile } from "node:child_process";
import { access, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CacheStore, RepoService, type RubyCriticAnalysis } from "@rails-flow-explorer/core-services";
import type { FeatureGraph } from "@rails-flow-explorer/graph-core";
import { createRfeMcpServer } from "../src/index.js";

const execFileAsync = promisify(execFile);

interface Envelope<T> {
  schemaVersion: string;
  repository: string | null;
  revision: string | null;
  generatedAt: string;
  providers: string[];
  truncated: boolean;
  data: T;
  evidence: Array<{ provider: string; kind: string; description: string }>;
  unverifiedNotes: string[];
}

function fixtureGraph(repository: string, revision: string, query: string): FeatureGraph {
  return {
    repository,
    revision,
    query,
    generatedAt: "2026-12-29T00:00:00.000Z",
    providers: ["test"],
    nodes: [
      {
        id: "service:CheckoutService",
        kind: "service",
        label: "CheckoutService",
        file: "app/services/checkout_service.rb",
        startLine: 1,
        endLine: 4,
        metadata: {},
        evidence: [],
      },
    ],
    edges: [],
  };
}

function fixtureReport(repo: string): string {
  return JSON.stringify({
    metadata: { rubycritic: { version: "5.0.0" } },
    score: 68,
    analysed_modules: [
      {
        name: "Copy",
        path: path.join(repo, "app/services/checkout_service.rb"),
        smells: [
          {
            type: "DuplicateCode",
            context: "Identical code",
            message: "found in 2 nodes",
            cost: 6,
            score: 164,
            status: "new",
            locations: [
              { path: path.join(repo, "app/services/checkout_service.rb"), line: 2 },
              { path: path.join(repo, "app/models/order.rb"), line: 2 },
            ],
          },
          {
            type: "LongParameterList",
            context: "CheckoutService#call",
            message: "has 5 parameters",
            cost: 0,
            score: null,
            status: "new",
            locations: [{ path: path.join(repo, "app/services/checkout_service.rb"), line: 2 }],
          },
        ],
        churn: 4,
        committed_at: "2026-12-29 08:30:00 +0530",
        complexity: 41.2,
        duplication: 60,
        methods_count: 2,
        cost: 4.6,
        rating: "C",
      },
      {
        name: "Order",
        path: path.join(repo, "app/models/order.rb"),
        smells: [
          {
            type: "HighComplexity",
            context: "Order#total",
            message: "has a flog score of 42",
            cost: 0,
            score: 42,
            status: "new",
            locations: [{ path: path.join(repo, "app/models/order.rb"), line: 3 }],
          },
        ],
        churn: 1,
        committed_at: null,
        complexity: 42,
        duplication: 0,
        methods_count: 1,
        cost: 2.1,
        rating: "B",
      },
    ],
  });
}

async function writeFakeRubyCritic(file: string, fixture: string): Promise<void> {
  const lines = [
    "#!/bin/sh",
    "set -eu",
    "out=''",
    "prev=''",
    'for arg in "$@"; do',
    '  if [ "$prev" = "--path" ]; then out="$arg"; fi',
    '  prev="$arg"',
    "done",
    'mkdir -p "$out"',
    `cp '${fixture}' "$out/report.json"`,
  ];
  await writeFile(file, `${lines.join("\n")}\n`, { mode: 0o755 });
}

async function writeFailingRubyCritic(file: string): Promise<void> {
  await writeFile(
    file,
    "#!/bin/sh\nprintf 'boom\\nAPI_KEY=super-secret-token\\n' >&2\nexit 7\n",
    { mode: 0o755 },
  );
}

async function writeMarkerRubyCritic(file: string, marker: string): Promise<void> {
  await writeFile(file, `#!/bin/sh\nprintf ran > '${marker}'\nexit 0\n`, { mode: 0o755 });
}

function parseJsonResult<T>(result: { content: Array<{ type: string; text?: string }>; isError?: boolean }): T {
  const text = result.content.find((content) => content.type === "text")?.text ?? "{}";
  return JSON.parse(text) as T;
}

describe("RubyCritic MCP integration", () => {
  let root: string;
  let repoDir: string;
  let cache: CacheStore;
  let fakeRubyCritic: string;
  let missingRubyCritic: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "rfe-rc-mcp-"));
    repoDir = path.join(root, "shop");
    await mkdir(path.join(repoDir, "config"), { recursive: true });
    await mkdir(path.join(repoDir, "app/services"), { recursive: true });
    await mkdir(path.join(repoDir, "app/models"), { recursive: true });
    await writeFile(path.join(repoDir, "Gemfile"), 'source "https://rubygems.org"\n');
    await writeFile(path.join(repoDir, "config/routes.rb"), "Rails.application.routes.draw {}\n");
    await writeFile(
      path.join(repoDir, "app/services/checkout_service.rb"),
      "class CheckoutService\n  def self.call\n    :ok\n  end\nend\n",
    );
    await writeFile(path.join(repoDir, "app/models/order.rb"), "class Order\n  def total\n    1\n  end\nend\n");
    await execFileAsync("git", ["init"], { cwd: repoDir });
    await execFileAsync("git", ["config", "user.email", "test@example.com"], { cwd: repoDir });
    await execFileAsync("git", ["config", "user.name", "Test"], { cwd: repoDir });
    await writeFile(path.join(repoDir, ".gitignore"), ".env\n");
    await execFileAsync("git", ["add", "Gemfile", "config", "app", ".gitignore"], { cwd: repoDir });
    await execFileAsync("git", ["commit", "-m", "init"], { cwd: repoDir });

    cache = new CacheStore(path.join(root, "cache.db"));
    const fixturePath = path.join(root, "fixture.json");
    await writeFile(fixturePath, fixtureReport(repoDir));
    fakeRubyCritic = path.join(root, "fake-rubycritic");
    await writeFakeRubyCritic(fakeRubyCritic, fixturePath);
    missingRubyCritic = path.join(root, "missing-rubycritic");
    vi.stubEnv("XDG_CACHE_HOME", path.join(root, "xdg-cache"));
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    cache.close();
    await rm(root, { recursive: true, force: true });
  });

  async function commitConfig(text: string): Promise<void> {
    await writeFile(path.join(repoDir, ".rfe.yml"), text);
    await execFileAsync("git", ["add", ".rfe.yml"], { cwd: repoDir });
    await execFileAsync("git", ["commit", "-m", "rfe config"], { cwd: repoDir });
  }

  async function connectClient() {
    const repoService = new RepoService(cache, async ({ repository, revision, query }) =>
      fixtureGraph(repository, revision, query));
    const registered = await repoService.registerRepo(repoDir, "shop");
    const mcpServer = createRfeMcpServer({
      repoService,
      uiBaseUrl: "http://127.0.0.1:5173",
      probeRailsAiContext: async () => "rails-ai-context test",
    });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "rubycritic-test", version: "0.1.0" });
    await Promise.all([mcpServer.connect(serverTransport), client.connect(clientTransport)]);
    const callRaw = async (name: string, args: Record<string, unknown> = {}) =>
      (await client.callTool({ name, arguments: { repoId: registered.id, ...args } })) as {
        content: Array<{ type: string; text?: string }>;
        isError?: boolean;
      };
    const close = () => Promise.all([client.close(), mcpServer.close()]);
    return { repoService, registered, callRaw, close };
  }

  async function currentRevision(repoService: RepoService, repoId: string): Promise<string> {
    const freshness = await repoService.inspectFreshness();
    return freshness.find((item) => item.id === repoId)?.currentRevision ?? "";
  }

  async function repoTree(): Promise<string[]> {
    const entries = (await readdir(repoDir, { recursive: true })).map(String);
    return entries
      .filter((entry) => entry !== ".git" && !entry.startsWith(`.git${path.sep}`))
      .sort();
  }

  it("runs RubyCritic independently of the quality gate without writing to the repository", async () => {
    vi.stubEnv("RFE_RUBYCRITIC_PATH", fakeRubyCritic);
    await commitConfig("quality:\n  max_nesting: 3\n");
    const { repoService, registered, close } = await connectClient();
    const expectedRevision = await currentRevision(repoService, registered.id);
    const before = await repoTree();

    const analysis = await repoService.analyzeRubyCritic(registered.id);

    expect(analysis.status).toBe("ok");
    if (analysis.status !== "ok") throw new Error("expected an ok RubyCritic analysis");
    expect(analysis.version).toBe("5.0.0");
    expect(analysis.analyzedRevision).toBe(expectedRevision);
    expect(analysis.score).toBe(68);
    expect(analysis.files.map((file) => file.path)).toEqual([
      "app/models/order.rb",
      "app/services/checkout_service.rb",
    ]);
    expect(analysis.smells.map((smell) => smell.rule).sort()).toEqual([
      "rubycritic_flay_duplicate_code",
      "rubycritic_flog_high_complexity",
      "rubycritic_reek_long_parameter_list",
    ]);
    const duplicate = analysis.smells.find((smell) => smell.rule === "rubycritic_flay_duplicate_code");
    expect(duplicate).toMatchObject({
      file: "app/models/order.rb",
      line: 2,
      relatedFiles: ["app/services/checkout_service.rb"],
    });
    expect(duplicate?.fingerprint).toMatch(/^[a-f0-9]{16}$/);
    expect(JSON.stringify(analysis)).not.toContain(repoDir);
    expect(await repoTree()).toEqual(before);
    const stateRoot = path.join(root, "xdg-cache", "rails-flow-explorer", "rubycritic");
    expect(await readdir(stateRoot)).toEqual([]);
    await close();
  });

  it("exposes rfe_rubycritic_report with versioned evidence including version and analyzed revision", async () => {
    vi.stubEnv("RFE_RUBYCRITIC_PATH", fakeRubyCritic);
    await commitConfig("quality:\n  max_nesting: 3\n");
    const { repoService, registered, callRaw, close } = await connectClient();
    const expectedRevision = await currentRevision(repoService, registered.id);

    const result = parseJsonResult<Envelope<RubyCriticAnalysis>>(await callRaw("rfe_rubycritic_report"));

    expect(result.schemaVersion).toBe("1.0");
    expect(result.repository).toBe(registered.id);
    expect(result.revision).toBe(expectedRevision);
    expect(result.providers).toContain("rubycritic");
    expect(result.data.status).toBe("ok");
    expect(result.data.analyzedRevision).toBe(expectedRevision);
    if (result.data.status !== "ok") throw new Error("expected an ok RubyCritic analysis");
    expect(result.data.version).toBe("5.0.0");
    expect(result.evidence.some((item) =>
      item.provider === "rubycritic"
      && item.kind === "static_analysis"
      && item.description.includes("5.0.0")
      && item.description.includes(expectedRevision))).toBe(true);
    expect(result.unverifiedNotes).toEqual([]);
    await close();
  });

  it("accepts an explicit configPath for rfe_rubycritic_report", async () => {
    await writeFile(path.join(repoDir, "custom-rfe.yml"), "quality:\n  excluded_paths:\n    - app/services/\n");
    await execFileAsync("git", ["add", "custom-rfe.yml"], { cwd: repoDir });
    await execFileAsync("git", ["commit", "-m", "custom rfe config"], { cwd: repoDir });
    await commitConfig("quality:\n  max_nesting: 3\n");
    vi.stubEnv("RFE_RUBYCRITIC_PATH", fakeRubyCritic);
    const { callRaw, close } = await connectClient();

    const result = parseJsonResult<Envelope<RubyCriticAnalysis>>(
      await callRaw("rfe_rubycritic_report", { configPath: "custom-rfe.yml" }),
    );

    expect(result.data.status).toBe("ok");
    if (result.data.status !== "ok") throw new Error("expected an ok RubyCritic analysis");
    expect(result.data.files.map((file) => file.path)).toEqual(["app/models/order.rb"]);
    await close();
  });

  it("returns honest unavailable and failed states with sanitized diagnostics", async () => {
    vi.stubEnv("RFE_RUBYCRITIC_PATH", missingRubyCritic);
    await commitConfig("quality:\n  max_nesting: 3\n");
    const { repoService, registered, callRaw, close } = await connectClient();
    const revision = await currentRevision(repoService, registered.id);

    const unavailable = parseJsonResult<Envelope<RubyCriticAnalysis>>(await callRaw("rfe_rubycritic_report"));
    expect(unavailable.data).toMatchObject({ status: "unavailable", analyzedRevision: revision });
    if (unavailable.data.status !== "unavailable") throw new Error("expected unavailable");
    expect(unavailable.data.reason).toContain("not runnable");
    expect(unavailable.revision).toBe(revision);
    expect(unavailable.providers).not.toContain("rubycritic");
    expect(unavailable.evidence).toEqual([]);
    expect(unavailable.unverifiedNotes.join("\n")).toContain("unavailable");

    const failing = path.join(root, "failing-rubycritic");
    await writeFailingRubyCritic(failing);
    vi.stubEnv("RFE_RUBYCRITIC_PATH", failing);
    const failedRevision = await currentRevision(repoService, registered.id);

    const failed = parseJsonResult<Envelope<RubyCriticAnalysis>>(await callRaw("rfe_rubycritic_report"));
    expect(failed.data).toMatchObject({ status: "failed", analyzedRevision: failedRevision });
    if (failed.data.status !== "failed") throw new Error("expected failed");
    expect(failed.data.reason).toContain("did not complete");
    const diagnostics = failed.data.diagnostics.join("\n");
    expect(diagnostics).toContain("boom");
    expect(diagnostics).toContain("API_KEY=[REDACTED]");
    expect(diagnostics).not.toContain("super-secret-token");
    expect(failed.unverifiedNotes.join("\n")).toContain("failed");
    await close();
  });

  it("includes RubyCritic in overview and gate only when configured and never spawns it while disabled", async () => {
    const marker = path.join(root, "marker");
    const markerRubyCritic = path.join(root, "marker-rubycritic");
    await writeMarkerRubyCritic(markerRubyCritic, marker);
    vi.stubEnv("RFE_RUBYCRITIC_PATH", markerRubyCritic);
    await commitConfig("quality:\n  max_nesting: 3\n");
    const { repoService, registered, callRaw, close } = await connectClient();

    const disabled = await repoService.analyzeQualityOverview(registered.id);
    expect(disabled.rubyCritic.status).toBe("disabled");
    if (disabled.rubyCritic.status !== "disabled") throw new Error("expected disabled RubyCritic");
    expect(disabled.rubyCritic.analyzedRevision).toBe(disabled.revision);
    expect(disabled.rubyCritic.reason.length).toBeGreaterThan(0);
    expect(disabled.gate.summary.rubyCriticViolations).toBe(0);
    expect(disabled.gate.violations.some((violation) => violation.rule.startsWith("rubycritic_"))).toBe(false);
    await expect(access(marker)).rejects.toThrow();

    vi.stubEnv("RFE_RUBYCRITIC_PATH", fakeRubyCritic);
    await commitConfig("quality:\n  rubycritic_enabled: true\n");
    const enabled = await repoService.analyzeQualityOverview(registered.id);
    expect(enabled.rubyCritic.status).toBe("ok");
    if (enabled.rubyCritic.status !== "ok") throw new Error("expected ok RubyCritic overview");
    expect(enabled.rubyCritic.version).toBe("5.0.0");
    expect(enabled.rubyCritic.analyzedRevision).toBe(enabled.revision);
    expect(enabled.gate.summary.rubyCriticViolations).toBe(3);
    expect(enabled.gate.violations
      .filter((violation) => violation.rule.startsWith("rubycritic_"))
      .map((violation) => violation.rule)
      .sort()).toEqual([
      "rubycritic_flay_duplicate_code",
      "rubycritic_flog_high_complexity",
      "rubycritic_reek_long_parameter_list",
    ]);

    const gate = parseJsonResult<Envelope<{
      passed: boolean;
      summary: { rubyCriticViolations: number };
      violations: Array<{ rule: string }>;
    }>>(await callRaw("rfe_quality_gate"));
    expect(gate.data.summary.rubyCriticViolations).toBe(3);
    expect(gate.data.violations.some((violation) => violation.rule === "rubycritic_flay_duplicate_code")).toBe(true);

    vi.stubEnv("RFE_RUBYCRITIC_PATH", missingRubyCritic);
    await commitConfig("quality:\n  rubycritic_required: true\n");
    const required = await repoService.analyzeQualityOverview(registered.id);
    expect(required.rubyCritic.status).toBe("unavailable");
    expect(required.gate.passed).toBe(false);
    expect(required.gate.violations.map((violation) => violation.rule)).toContain("rubycritic_unavailable");
    expect(required.gate.summary.rubyCriticViolations).toBe(1);
    await close();
  }, 30000);
});
