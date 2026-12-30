import { execFile } from "node:child_process";
import { access, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CacheStore, RepoService, type ExternalQualityReport } from "@rails-flow-explorer/core-services";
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

function rawRuboCop(repoDir: string): unknown {
  return {
    metadata: { rubocop_version: "1.93.0" },
    files: [
      {
        path: path.join(repoDir, "app/models/user.rb"),
        offenses: [
          {
            severity: "convention",
            message: "Missing top-level documentation comment for `class User`.",
            cop_name: "Style/Documentation",
            location: { start_line: 1 },
          },
          {
            severity: "error",
            message: "Method has too many lines. [40/10]",
            cop_name: "Metrics/MethodLength",
            location: { start_line: 5 },
          },
          {
            severity: "warning",
            message: "Line is too long. [120/100]",
            cop_name: "Layout/LineLength",
            location: { start_line: 9 },
          },
        ],
      },
    ],
    summary: { inspected_file_count: 2 },
  };
}

function rawBrakeman(repoDir: string): unknown {
  return {
    scan_info: { brakeman_version: "8.1.1", checks_performed: ["Redirect", "SQL"] },
    warnings: [
      {
        warning_type: "Redirect",
        warning_code: 18,
        check_name: "Redirect",
        message: "Possible unprotected redirect",
        file: path.join(repoDir, "app/controllers/users_controller.rb"),
        line: 3,
        confidence: "High",
        cwe_id: [601],
      },
      {
        warning_type: "SQL Injection",
        warning_code: 0,
        check_name: "SQL",
        message: "Possible SQL injection",
        file: path.join(repoDir, "app/controllers/users_controller.rb"),
        line: 5,
        confidence: "Medium",
        cwe_id: [89],
      },
    ],
    ignored_warnings: [],
    errors: [],
    obsolete: [],
  };
}

function rawBundlerAudit(): unknown {
  return {
    version: "0.9.3",
    created_at: "2026-12-29 19:25:20 +0530",
    results: [
      {
        type: "unpatched_gem",
        gem: { name: "rack", version: "2.0.1" },
        advisory: {
          id: "CVE-2018-16471",
          title: "Possible XSS vulnerability in Rack",
          criticality: "medium",
          cve: "2018-16471",
          ghsa: "5r2p-j47h-mhpg",
          url: "https://example.test/CVE-2018-16471",
          patched_versions: ["~> 1.6.11", ">= 2.0.6"],
        },
      },
      {
        type: "unpatched_gem",
        gem: { name: "rails", version: "6.0.0" },
        advisory: {
          id: "CVE-2020-0001",
          title: "Critical Rails issue",
          criticality: "critical",
          cve: "2020-0001",
          ghsa: null,
          url: "https://example.test/CVE-2020-0001",
          patched_versions: [">= 6.0.3"],
        },
      },
    ],
  };
}

async function writeFakeTool(
  file: string,
  outputFlag: string,
  fixture: string,
  exitCode: number,
): Promise<void> {
  const lines = [
    "#!/bin/sh",
    "set -eu",
    "out=''",
    "prev=''",
    'for arg in "$@"; do',
    `  if [ "$prev" = "${outputFlag}" ]; then out="$arg"; fi`,
    '  prev="$arg"',
    "done",
    `cp '${fixture}' "$out"`,
    `exit ${exitCode}`,
  ];
  await writeFile(file, `${lines.join("\n")}\n`, { mode: 0o755 });
}

async function writeFailingTool(file: string): Promise<void> {
  await writeFile(file, "#!/bin/sh\nprintf 'boom\\nAPI_KEY=super-secret-token\\n' >&2\nexit 7\n", {
    mode: 0o755,
  });
}

async function writeMarkerTool(file: string, marker: string): Promise<void> {
  await writeFile(file, `#!/bin/sh\nprintf ran > '${marker}'\nexit 0\n`, { mode: 0o755 });
}

async function exists(file: string): Promise<boolean> {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

function parseJsonResult<T>(result: { content: Array<{ type: string; text?: string }>; isError?: boolean }): T {
  const text = result.content.find((content) => content.type === "text")?.text ?? "{}";
  return JSON.parse(text) as T;
}

describe("external quality MCP integration", () => {
  let root: string;
  let repoDir: string;
  let cache: CacheStore;
  let fakeTools: { rubocop: string; brakeman: string; bundlerAudit: string };

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "rfe-ext-mcp-"));
    repoDir = path.join(root, "shop");
    await mkdir(path.join(repoDir, "config"), { recursive: true });
    await mkdir(path.join(repoDir, "app/models"), { recursive: true });
    await mkdir(path.join(repoDir, "app/controllers"), { recursive: true });
    await writeFile(path.join(repoDir, "Gemfile"), 'source "https://rubygems.org"\n');
    await writeFile(path.join(repoDir, "Gemfile.lock"), "GEM\n  specs:\n    rack (2.0.1)\n");
    await writeFile(path.join(repoDir, "config/routes.rb"), "Rails.application.routes.draw {}\n");
    await writeFile(path.join(repoDir, "app/models/user.rb"), "class User\nend\n");
    await writeFile(
      path.join(repoDir, "app/controllers/users_controller.rb"),
      "class UsersController\nend\n",
    );
    await execFileAsync("git", ["init"], { cwd: repoDir });
    await execFileAsync("git", ["config", "user.email", "test@example.com"], { cwd: repoDir });
    await execFileAsync("git", ["config", "user.name", "Test"], { cwd: repoDir });
    await writeFile(path.join(repoDir, ".gitignore"), ".env\n");

    const fixtures = {
      rubocop: path.join(root, "rubocop.json"),
      brakeman: path.join(root, "brakeman.json"),
      bundlerAudit: path.join(root, "bundler-audit.json"),
    };
    await writeFile(fixtures.rubocop, JSON.stringify(rawRuboCop(repoDir)));
    await writeFile(fixtures.brakeman, JSON.stringify(rawBrakeman(repoDir)));
    await writeFile(fixtures.bundlerAudit, JSON.stringify(rawBundlerAudit()));
    fakeTools = {
      rubocop: path.join(root, "fake-rubocop"),
      brakeman: path.join(root, "fake-brakeman"),
      bundlerAudit: path.join(root, "fake-bundler-audit"),
    };
    await writeFakeTool(fakeTools.rubocop, "--out", fixtures.rubocop, 1);
    await writeFakeTool(fakeTools.brakeman, "-o", fixtures.brakeman, 0);
    await writeFakeTool(fakeTools.bundlerAudit, "--output", fixtures.bundlerAudit, 1);

    cache = new CacheStore(path.join(root, "cache.db"));
    vi.stubEnv("XDG_CACHE_HOME", path.join(root, "xdg-cache"));
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    cache.close();
    await rm(root, { recursive: true, force: true });
  });

  async function commitConfig(content: string, filename = ".rfe.yml"): Promise<void> {
    await writeFile(path.join(repoDir, filename), content);
    await execFileAsync("git", ["add", filename], { cwd: repoDir });
    await execFileAsync("git", ["commit", "-m", "rfe config"], { cwd: repoDir });
  }

  async function initGit(): Promise<void> {
    await execFileAsync("git", ["add", "-A"], { cwd: repoDir });
    await execFileAsync("git", ["commit", "-m", "init"], { cwd: repoDir });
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
    const client = new Client({ name: "external-quality-test", version: "0.1.0" });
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

  it("reports all three providers disabled by default without spawning configured executables", async () => {
    const markers = {
      rubocop: path.join(root, "rubocop.marker"),
      brakeman: path.join(root, "brakeman.marker"),
      bundlerAudit: path.join(root, "bundler-audit.marker"),
    };
    const markerTools = {
      rubocop: path.join(root, "marker-rubocop"),
      brakeman: path.join(root, "marker-brakeman"),
      bundlerAudit: path.join(root, "marker-bundler-audit"),
    };
    await writeMarkerTool(markerTools.rubocop, markers.rubocop);
    await writeMarkerTool(markerTools.brakeman, markers.brakeman);
    await writeMarkerTool(markerTools.bundlerAudit, markers.bundlerAudit);
    await commitConfig([
      "quality:",
      `  rubocop_path: ${markerTools.rubocop}`,
      `  brakeman_path: ${markerTools.brakeman}`,
      `  bundler_audit_path: ${markerTools.bundlerAudit}`,
    ].join("\n") + "\n");
    await initGit();
    const { repoService, registered, callRaw, close } = await connectClient();
    const expectedRevision = await currentRevision(repoService, registered.id);

    const result = parseJsonResult<Envelope<ExternalQualityReport>>(
      await callRaw("rfe_external_quality_report"),
    );

    expect(result.schemaVersion).toBe("1.0");
    expect(result.repository).toBe(registered.id);
    expect(result.revision).toBe(expectedRevision);
    expect(result.providers).toEqual([]);
    expect(result.evidence).toEqual([]);
    expect(result.data.rubocop).toMatchObject({
      tool: "rubocop",
      status: "disabled",
      analyzedRevision: expectedRevision,
      findings: [],
      diagnostics: [],
      summary: { total: 0, errors: 0, warnings: 0 },
    });
    expect(result.data.rubocop.reason).toContain("quality.rubocop_enabled");
    expect(result.data.brakeman).toMatchObject({
      tool: "brakeman",
      status: "disabled",
      analyzedRevision: expectedRevision,
    });
    expect(result.data.brakeman.reason).toContain("quality.brakeman_enabled");
    expect(result.data.bundlerAudit).toMatchObject({
      tool: "bundler-audit",
      status: "disabled",
      analyzedRevision: expectedRevision,
    });
    expect(result.data.bundlerAudit.reason).toContain("quality.bundler_audit_enabled");
    expect(result.unverifiedNotes).toHaveLength(3);
    const notes = result.unverifiedNotes.join("\n");
    expect(notes).toContain("RuboCop");
    expect(notes).toContain("Brakeman");
    expect(notes).toContain("bundler-audit");
    expect(notes).toContain("disabled");
    expect(notes).toContain("quality.rubocop_enabled");
    expect(notes).toContain("quality.bundler_audit_enabled");
    expect(await exists(markers.rubocop)).toBe(false);
    expect(await exists(markers.brakeman)).toBe(false);
    expect(await exists(markers.bundlerAudit)).toBe(false);
    await close();
  });

  it("runs enabled providers and returns versioned evidence with sanitized repo-relative findings", async () => {
    await commitConfig([
      "quality:",
      "  rubocop_enabled: true",
      "  brakeman_enabled: true",
      "  bundler_audit_enabled: true",
    ].join("\n") + "\n");
    vi.stubEnv("RFE_RUBOCOP_ENABLED", "true");
    vi.stubEnv("RFE_RUBOCOP_PATH", fakeTools.rubocop);
    vi.stubEnv("RFE_BRAKEMAN_PATH", fakeTools.brakeman);
    vi.stubEnv("RFE_BUNDLER_AUDIT_PATH", fakeTools.bundlerAudit);
    await initGit();
    const { repoService, registered, callRaw, close } = await connectClient();
    const expectedRevision = await currentRevision(repoService, registered.id);
    const before = await repoTree();

    const result = parseJsonResult<Envelope<ExternalQualityReport>>(
      await callRaw("rfe_external_quality_report"),
    );

    expect(result.schemaVersion).toBe("1.0");
    expect(result.repository).toBe(registered.id);
    expect(result.revision).toBe(expectedRevision);
    expect(result.providers).toEqual(["rubocop", "brakeman", "bundler-audit"]);
    expect(result.data.rubocop).toMatchObject({
      status: "ok",
      version: "1.93.0",
      analyzedRevision: expectedRevision,
      summary: { total: 3, errors: 1, warnings: 2 },
    });
    expect(result.data.rubocop.findings.map((finding) => finding.rule)).toEqual([
      "rubocop_style_documentation",
      "rubocop_metrics_method_length",
      "rubocop_layout_line_length",
    ]);
    expect(result.data.brakeman).toMatchObject({
      status: "ok",
      version: "8.1.1",
      analyzedRevision: expectedRevision,
      summary: { total: 2, errors: 1, warnings: 1 },
    });
    expect(result.data.brakeman.findings.map((finding) => finding.rule)).toEqual([
      "brakeman_redirect",
      "brakeman_sql",
    ]);
    expect(result.data.bundlerAudit).toMatchObject({
      status: "ok",
      version: "0.9.3",
      analyzedRevision: expectedRevision,
      summary: { total: 2, errors: 1, warnings: 1 },
    });
    expect(result.data.bundlerAudit.findings.map((finding) => finding.rule)).toEqual([
      "bundler_audit_cve_2018_16471",
      "bundler_audit_cve_2020_0001",
    ]);
    expect(result.data.bundlerAudit.findings[0]).toMatchObject({
      file: "Gemfile.lock",
      severity: "warning",
    });
    expect(JSON.stringify(result)).not.toContain(repoDir);

    expect(result.evidence).toHaveLength(3);
    expect(result.evidence.map((item) => item.provider)).toEqual(["rubocop", "brakeman", "bundler-audit"]);
    expect(result.evidence.every((item) => item.kind === "static_analysis")).toBe(true);
    const rubocopEvidence = result.evidence.find((item) => item.provider === "rubocop");
    expect(rubocopEvidence?.description).toContain("1.93.0");
    expect(rubocopEvidence?.description).toContain(expectedRevision);
    expect(rubocopEvidence?.description).toContain("3 finding(s)");
    const brakemanEvidence = result.evidence.find((item) => item.provider === "brakeman");
    expect(brakemanEvidence?.description).toContain("8.1.1");
    expect(brakemanEvidence?.description).toContain(expectedRevision);
    expect(brakemanEvidence?.description).toContain("2 finding(s)");
    const bundlerEvidence = result.evidence.find((item) => item.provider === "bundler-audit");
    expect(bundlerEvidence?.description).toContain("0.9.3");
    expect(bundlerEvidence?.description).toContain(expectedRevision);
    expect(bundlerEvidence?.description).toContain("2 finding(s)");
    expect(result.unverifiedNotes).toEqual([]);

    expect(await repoTree()).toEqual(before);
    for (const dir of ["rubocop", "brakeman", "bundler-audit"]) {
      expect(await readdir(path.join(root, "xdg-cache", "rails-flow-explorer", dir))).toEqual([]);
    }
    await close();
  }, 15000);

  it("accepts an explicit configPath for rfe_external_quality_report", async () => {
    await commitConfig("quality:\n  brakeman_enabled: true\n", "custom-rfe.yml");
    await commitConfig("quality:\n  max_nesting: 3\n");
    vi.stubEnv("RFE_BRAKEMAN_PATH", fakeTools.brakeman);
    const { callRaw, close } = await connectClient();

    const result = parseJsonResult<Envelope<ExternalQualityReport>>(
      await callRaw("rfe_external_quality_report", { configPath: "custom-rfe.yml" }),
    );

    expect(result.data).toMatchObject({
      rubocop: { status: "disabled" },
      brakeman: { status: "ok" },
      bundlerAudit: { status: "disabled" },
    });
    expect(result.providers).toEqual(["brakeman"]);
    await close();
  });

  it("reports unavailable, failed, and disabled provider states honestly with sanitized diagnostics", async () => {
    const failingBrakeman = path.join(root, "failing-brakeman");
    await writeFailingTool(failingBrakeman);
    await commitConfig([
      "quality:",
      "  rubocop_enabled: true",
      "  brakeman_enabled: true",
    ].join("\n") + "\n");
    vi.stubEnv("RFE_RUBOCOP_ENABLED", "true");
    vi.stubEnv("RFE_RUBOCOP_PATH", path.join(root, "missing-rubocop"));
    vi.stubEnv("RFE_BRAKEMAN_PATH", failingBrakeman);
    await initGit();
    const { repoService, registered, callRaw, close } = await connectClient();
    const expectedRevision = await currentRevision(repoService, registered.id);

    const result = parseJsonResult<Envelope<ExternalQualityReport>>(
      await callRaw("rfe_external_quality_report"),
    );

    expect(result.revision).toBe(expectedRevision);
    expect(result.providers).toEqual([]);
    expect(result.evidence).toEqual([]);
    expect(result.data.rubocop).toMatchObject({
      status: "unavailable",
      analyzedRevision: expectedRevision,
    });
    expect(result.data.rubocop.reason).toContain("not runnable");
    expect(result.data.brakeman).toMatchObject({
      status: "failed",
      analyzedRevision: expectedRevision,
    });
    expect(result.data.brakeman.reason).toContain("did not complete");
    const diagnostics = result.data.brakeman.diagnostics.join("\n");
    expect(diagnostics).toContain("boom");
    expect(diagnostics).toContain("API_KEY=[REDACTED]");
    expect(diagnostics).not.toContain("super-secret-token");
    expect(result.data.bundlerAudit.status).toBe("disabled");

    const notes = result.unverifiedNotes.join("\n");
    expect(notes).toContain("RuboCop");
    expect(notes).toContain("unavailable");
    expect(notes).toContain("not runnable");
    expect(notes).toContain("Brakeman");
    expect(notes).toContain("failed");
    expect(notes).toContain("bundler-audit");
    expect(notes).toContain("disabled");
    expect(notes).not.toContain("super-secret-token");
    await close();
  }, 15000);

  it("registers rfe_external_quality_report as a read-only tool in capabilities", async () => {
    await initGit();
    const { callRaw, close } = await connectClient();

    const capabilities = parseJsonResult<Envelope<{ tools: string[]; readOnly: boolean }>>(
      await callRaw("rfe_get_capabilities"),
    );

    expect(capabilities.data.readOnly).toBe(true);
    expect(capabilities.data.tools).toContain("rfe_external_quality_report");
    await close();
  });
});
