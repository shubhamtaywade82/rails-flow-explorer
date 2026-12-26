import { FeatureGraphSchema } from "@rails-flow-explorer/graph-core";
import { describe, expect, it } from "vitest";
import {
  buildSanitizedEnv,
  classNameFromFile,
  exploreRailsFeature,
  featureTerm,
  nodeIdentityFromPath,
  parseAnalyzeFeatureOutput,
  parseDependencyGraphOutput,
  parseJobPatternOutput,
  parseTraceOutput,
  type McpCaller,
} from "../src/index.js";

const SAMPLE_ANALYZE_FEATURE = `# Feature Analysis: secret

## Models (2)

### SecretVersion
**Table:** \`secret_versions\`
**Columns:** vault_secret_id:uuid, version_number:integer
**Associations:** belongs_to :vault_secret
**Validations:** presence on vault_secret

### VaultSecret
**Table:** \`vault_secrets\`
**Columns:** workspace_id:uuid, path:string, name:string
**Associations:** belongs_to :workspace, has_many :versions
**Validations:** presence on workspace

## Controllers (1)

### Api::V1::SecretsController
- **Actions:** create, index, show
- **Inherited filters:** set_request_context _(from ApplicationController)_, authenticate! _(from Authentication via ApplicationController)_
- **Filters:** before require_admin! only: create

## Routes (2)
- \`GET\` \`/api/v1/secrets\` → api/v1/secrets#index \`api_v1_secrets_path\`
- \`POST\` \`/api/v1/secrets\` → api/v1/secrets#create

## Services (2)
- \`app/services/secrets/write_version.rb\` (40 lines)
  Methods: self.call, self.append_version, self.validate_value!
  Called by: \`app/controllers/api/v1/secrets_controller.rb\`, \`app/controllers/api/v1/secrets/rotations_controller.rb\`
- \`app/services/connections/sweep.rb\` (39 lines)
  Methods: self.call
  Called by: \`app/jobs/refresh_sweep_job.rb\`

## Tests (2)
- \`spec/models/vault_secret_spec.rb\` (6 tests)
- \`spec/requests/secrets_spec.rb\` (15 tests)

## Callbacks
- SecretLease: before_validation [inline_block]
`;

const SAMPLE_DEPENDENCY_GRAPH = `# Dependency Graph

\`\`\`mermaid
graph LR
  SecretVersion -->|belongs_to| VaultSecret
  VaultSecret -->|belongs_to| Workspace
  VaultSecret -->|has_many| SecretVersion
\`\`\`
`;

const SAMPLE_JOBS = `# Background Jobs (1)

## RefreshSweepJob
- **File:** \`app/jobs/refresh_sweep_job.rb\` (5 lines)
- **Queue:** \`default\`
- **Perform:** \`perform\`
- **Calls:** Connections::Sweep.call
`;

const SAMPLE_TRACE = `# Trace: \`WriteVersion\`

## Called from (3 sites)
### app/controllers/api/v1/secrets_controller.rb (Controller) → \`POST /api/v1/secrets\`
  25: ::Secrets::WriteVersion.call(created, "secret.create", {})
### app/services/connections/outcome.rb (Service)
  37: versions[purpose] = Secrets::WriteVersion.call(binding.vault_secret, "secret.refresh", attributes)
### app/services/secrets/write_version.rb (Service)
  5: module WriteVersion

## Tested by (1 references)
- \`spec/services/secrets/write_version_spec.rb\` (1 reference)
`;

const CTX = {
  repository: "/repos/sentinel-vault",
  revision: "head",
  query: "secret",
};

describe("envSanitizer", () => {
  it("keeps safe runtime keys and strips secrets and broker credentials", () => {
    const env = buildSanitizedEnv({
      PATH: "/usr/bin",
      HOME: "/home/dev",
      RAILS_ENV: "production",
      SAMPLE_ACCESS_TOKEN: "secret-token",
      BROKER_API_KEY: "secret-key",
      DATABASE_URL: "postgres://prod",
      AWS_SECRET_ACCESS_KEY: "aws-secret",
    });

    expect(env.PATH).toBe("/usr/bin");
    expect(env.HOME).toBe("/home/dev");
    expect(env.RAILS_ENV).toBe("development");
    expect(env.SAMPLE_ACCESS_TOKEN).toBeUndefined();
    expect(env.BROKER_API_KEY).toBeUndefined();
    expect(env.DATABASE_URL).toBeUndefined();
    expect(env.AWS_SECRET_ACCESS_KEY).toBeUndefined();
  });

  it("infers RVM GEM_HOME and GEM_PATH from PATH when stripped by an MCP stdio transport", () => {
    const env = buildSanitizedEnv({
      PATH: "/home/dev/.rvm/gems/ruby-4.0.6/bin:/usr/bin",
      HOME: "/home/dev",
    });

    expect(env.GEM_HOME).toBe("/home/dev/.rvm/gems/ruby-4.0.6");
    expect(env.GEM_PATH).toBe("/home/dev/.rvm/gems/ruby-4.0.6:/home/dev/.rvm/gems/ruby-4.0.6@global");
  });
});

describe("rails-ai-context parsers", () => {
  it("parses analyze_feature output into routes, controllers, callbacks, services, models, tables, and tests", () => {
    const graph = parseAnalyzeFeatureOutput(SAMPLE_ANALYZE_FEATURE, CTX);
    const ids = graph.nodes.map((n) => n.id);

    expect(ids).toContain("route:POST:/api/v1/secrets");
    expect(ids).toContain("controller:Api::V1::SecretsController");
    expect(ids).toContain("service:Secrets::WriteVersion");
    expect(ids).toContain("model:VaultSecret");
    expect(ids).toContain("table:vault_secrets");
    expect(ids).toContain("test:spec/requests/secrets_spec.rb");

    const routeEdge = graph.edges.find(
      (e) =>
        e.source === "route:POST:/api/v1/secrets" &&
        e.target === "controller:Api::V1::SecretsController"
    );
    expect(routeEdge?.kind).toBe("routes_to");
    expect(routeEdge?.confidence).toBe("explicit");

    const callEdge = graph.edges.find(
      (e) =>
        e.source === "controller:Api::V1::SecretsController" &&
        e.target === "service:Secrets::WriteVersion"
    );
    expect(callEdge?.kind).toBe("calls");
    expect(callEdge?.confidence).toBe("inferred");
  });

  it("parses dependency_graph mermaid edges", () => {
    const graph = parseDependencyGraphOutput(SAMPLE_DEPENDENCY_GRAPH, CTX);
    expect(graph.edges.some((e) => e.kind === "belongs_to")).toBe(true);
    expect(graph.edges.some((e) => e.kind === "has_many")).toBe(true);
  });

  it("parses job_pattern and search_code trace outputs", () => {
    const jobsGraph = parseJobPatternOutput(SAMPLE_JOBS, CTX);
    expect(jobsGraph.nodes.some((n) => n.id === "job:RefreshSweepJob")).toBe(true);
    expect(
      jobsGraph.edges.some(
        (e) => e.source === "job:RefreshSweepJob" && e.target === "service:Connections::Sweep"
      )
    ).toBe(true);

    const traceGraph = parseTraceOutput(SAMPLE_TRACE, "WriteVersion", CTX);
    expect(
      traceGraph.edges.some(
        (e) =>
          e.source === "controller:Api::V1::SecretsController" &&
          e.target === "service:Secrets::WriteVersion"
      )
    ).toBe(true);
    expect(
      traceGraph.edges.some((e) => e.target === "test:spec/services/secrets/write_version_spec.rb")
    ).toBe(true);
  });

  it("orchestrates multiple tool calls via McpCaller and merges into one graph", async () => {
    const fakeCaller: McpCaller = {
      async callTool(name) {
        if (name === "rails_analyze_feature") return SAMPLE_ANALYZE_FEATURE;
        if (name === "rails_dependency_graph") return SAMPLE_DEPENDENCY_GRAPH;
        if (name === "rails_get_job_pattern") return SAMPLE_JOBS;
        if (name === "rails_search_code") return SAMPLE_TRACE;
        return "";
      },
      async listTools() {
        return ["rails_analyze_feature"];
      },
      async close() {},
    };

    const graph = await exploreRailsFeature({
      ...CTX,
      caller: fakeCaller,
    });
    expect(graph.nodes.length).toBeGreaterThan(6);
    expect(graph.edges.length).toBeGreaterThan(5);
    expect(graph.providers).toEqual(["rails-ai-context"]);
  });

  it("analyzes a namespaced class by its last segment but traces the full name", async () => {
    const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
    const recorder: McpCaller = {
      async callTool(name, args) {
        calls.push({ name, args });
        return name === "rails_analyze_feature" ? SAMPLE_ANALYZE_FEATURE : "";
      },
      async listTools() { return []; },
      async close() {},
    };
    await exploreRailsFeature({ ...CTX, query: "Live::ExitEngine", caller: recorder });
    expect(calls.find((c) => c.name === "rails_analyze_feature")?.args).toEqual({ feature: "ExitEngine" });
    expect(calls.find((c) => c.name === "rails_search_code")?.args).toMatchObject({ pattern: "Live::ExitEngine" });
    expect(featureTerm("agent trades in filters")).toBe("agent trades in filters");
  });

  it("parses callbacks, namespaced has_one associations, and preserves schema integrity", () => {
    const featureGraph = parseAnalyzeFeatureOutput(SAMPLE_ANALYZE_FEATURE, CTX);
    expect(() => FeatureGraphSchema.parse(featureGraph)).not.toThrow();
    expect(featureGraph.nodes.some((n) => n.kind === "callback" && n.label.includes("before_validation"))).toBe(true);

    const namespacedDeps = parseDependencyGraphOutput(
      "```mermaid\ngraph LR\n  Billing::Invoice -->|has_one| Billing::LineItem\n  Billing::Invoice -->|belongs_to| Account\n```",
      CTX
    );
    expect(() => FeatureGraphSchema.parse(namespacedDeps)).not.toThrow();
    expect(
      namespacedDeps.edges.some(
        (e) => e.source === "model:Billing::Invoice" && e.target === "model:Billing::LineItem" && e.kind === "has_one"
      )
    ).toBe(true);
  });

  it("counts dependency edges withdrawn because they fall outside the feature", async () => {
    const withUnrelatedEdge = SAMPLE_DEPENDENCY_GRAPH.replace(
      "graph LR\n",
      "graph LR\n  Audit::Log -->|belongs_to| Audit::Actor\n"
    );
    const caller: McpCaller = {
      async callTool(name) {
        if (name === "rails_analyze_feature") return SAMPLE_ANALYZE_FEATURE;
        if (name === "rails_dependency_graph") return withUnrelatedEdge;
        throw new Error(`${name} unavailable`);
      },
      async listTools() { return []; },
      async close() {},
    };
    const graph = await exploreRailsFeature({ ...CTX, caller });
    const deps = graph.coverage?.find((c) => c.capability === "rails_dependency_graph");
    expect(deps).toMatchObject({ provider: "rails-ai-context", status: "available", withdrawnEdges: 1 });
    expect(graph.edges.some((e) => e.source.includes("Audit::Log") || e.target.includes("Audit::Log"))).toBe(false);
  });

  it("tolerates optional secondary MCP tool failure while rejecting failed required feature analysis", async () => {
    const partialCaller: McpCaller = {
      async callTool(name) {
        if (name === "rails_analyze_feature") return SAMPLE_ANALYZE_FEATURE;
        throw new Error(`Secondary tool ${name} failed`);
      },
      async listTools() { return ["rails_analyze_feature"]; },
      async close() {},
    };
    const partial = await exploreRailsFeature({ ...CTX, caller: partialCaller });
    expect(() => FeatureGraphSchema.parse(partial)).not.toThrow();
    expect(partial.nodes.length).toBeGreaterThan(0);
    expect(partial.coverage?.map((c) => [c.capability, c.status])).toEqual([
      ["rails_analyze_feature", "available"],
      ["rails_dependency_graph", "unavailable"],
      ["rails_get_job_pattern", "unavailable"],
      ["rails_search_code", "unavailable"],
    ]);
    expect(partial.coverage?.every((c) => c.reason === undefined || c.reason === "tool call failed")).toBe(true);
    expect(JSON.stringify(partial)).not.toContain("Secondary tool");

    const brokenPrimary: McpCaller = {
      async callTool() { throw new Error("Primary tool error"); },
      async listTools() { return []; },
      async close() {},
    };
    await expect(exploreRailsFeature({ ...CTX, caller: brokenPrimary })).rejects.toThrow(/Primary tool error/);
  });

  it("reconciles acronym controller case differences across controllers, routes, and trace slices", async () => {
    const featureMd = [
      "# Feature Analysis: mcp",
      "",
      "## Controllers (1)",
      "### Api::MCP::QuestionsController",
      "- **Actions:** create",
      "",
      "## Routes (1)",
      "- `POST` `/api/mcp/questions` → api/mcp/questions#create `api_mcp_questions_path`",
      "",
    ].join("\n");
    const traceMd = [
      "# Trace: `mcp`",
      "",
      "## Called from (1 sites)",
      "### app/controllers/api/mcp/questions_controller.rb (Controller) → `POST /api/mcp/questions`",
      "  10: MCP::Questions.call",
      "",
    ].join("\n");
    const caller: McpCaller = {
      async callTool(name) {
        if (name === "rails_analyze_feature") return featureMd;
        if (name === "rails_search_code") return traceMd;
        return "";
      },
      async listTools() { return []; },
      async close() {},
    };

    const graph = await exploreRailsFeature({ ...CTX, query: "mcp", caller });
    const controllers = graph.nodes.filter((n) => n.kind === "controller");
    expect(controllers.map((n) => n.id)).toEqual(["controller:Api::MCP::QuestionsController"]);
    const routeEdge = graph.edges.find((e) => e.source === "route:POST:/api/mcp/questions" && e.kind === "routes_to");
    expect(routeEdge?.target).toBe("controller:Api::MCP::QuestionsController");
    expect(routeEdge?.id).toBe("route:POST:/api/mcp/questions->routes_to->controller:Api::MCP::QuestionsController");
  });
});

describe("test linkage for Minitest and RSpec", () => {
  it("links a Minitest file to the controller it names, and an RSpec file to its service", () => {
    const markdown = [
      "# Feature Analysis: expense",
      "",
      "## Controllers (1)",
      "### Api::V1::ExpensesController",
      "- **Actions:** index, create",
      "",
      "## Services (1)",
      "- `app/services/secrets/write_version.rb` (40 lines)",
      "",
      "## Tests (2)",
      "- `test/controllers/api/v1/expenses_controller_test.rb` (3 references)",
      "- `spec/services/secrets/write_version_spec.rb` (1 reference)",
      "",
    ].join("\n");
    const graph = parseAnalyzeFeatureOutput(markdown, CTX);
    const linked = (source: string, target: string) =>
      graph.edges.some((e) => e.kind === "tested_by" && e.source === source && e.target === target);
    expect(linked("controller:Api::V1::ExpensesController", "test:test/controllers/api/v1/expenses_controller_test.rb")).toBe(true);
    expect(linked("service:Secrets::WriteVersion", "test:spec/services/secrets/write_version_spec.rb")).toBe(true);
  });
});

describe("analysis provenance", () => {
  it("records a static-analysis notice when rails-ai-context could not boot the application", () => {
    const markdown = `${SAMPLE_ANALYZE_FEATURE}\n---\n_[STATIC] App boot failed (Bundler::GemNotFound: Could not find 136 gems). Serving static analysis._\n`;
    const graph = parseAnalyzeFeatureOutput(markdown, CTX);
    expect(graph.notes?.[0]).toMatch(/^Static analysis only: rails-ai-context could not boot the application\. App boot failed/);
    expect(parseAnalyzeFeatureOutput(SAMPLE_ANALYZE_FEATURE, CTX).notes).toBeUndefined();
  });
});

describe("parser fidelity: no invented symbols, feature-scoped secondary sources", () => {
  it("emits no node for a trace whose query matches no source file", () => {
    const graph = parseTraceOutput("# Trace: `subscription`\n\n## Called from (0 sites)\n", "subscription", CTX);
    expect(graph.nodes).toEqual([]);
    expect(graph.edges).toEqual([]);
  });

  it("reads only class references from a job's Calls line", () => {
    const jobs = `# Background Jobs (1)\n\n## BrokerSyncJob\n- **File:** \`app/jobs/broker_sync_job.rb\` (9 lines)\n- **Calls:** BrokerImportService.new, User.find, Connections::Sweep.call\n`;
    const graph = parseJobPatternOutput(jobs, CTX);
    const services = graph.nodes.filter((n) => n.kind === "service").map((n) => n.id).sort();
    expect(services).toEqual(["service:BrokerImportService", "service:Connections::Sweep"]);
  });

  it("drops application-wide jobs that do not touch the feature's own nodes", async () => {
    const caller: McpCaller = {
      async callTool(name) {
        if (name === "rails_analyze_feature") return SAMPLE_ANALYZE_FEATURE;
        if (name === "rails_get_job_pattern") {
          return `# Background Jobs (2)\n\n## WriteVersionSweepJob\n- **File:** \`app/jobs/write_version_sweep_job.rb\` (5 lines)\n- **Calls:** Secrets::WriteVersion.call\n\n## UnrelatedReportJob\n- **File:** \`app/jobs/unrelated_report_job.rb\` (5 lines)\n- **Calls:** Reporting::Generate.call\n`;
        }
        return "";
      },
      async listTools() { return []; },
      async close() {},
    };
    const graph = await exploreRailsFeature({ ...CTX, caller });
    expect(graph.nodes.some((n) => n.id === "job:WriteVersionSweepJob")).toBe(true);
    expect(graph.nodes.some((n) => n.id === "job:UnrelatedReportJob")).toBe(false);
    expect(graph.nodes.some((n) => n.id === "service:Reporting::Generate")).toBe(false);
  });
});

describe("concern path normalization and classification", () => {
  it("maps app/*/concerns/ and app/concerns/ to concern nodes without a Concerns:: prefix", () => {
    expect(classNameFromFile("app/services/concerns/dhanhq_error_handler.rb")).toBe("DhanhqErrorHandler");
    expect(classNameFromFile("app/services/concerns/dhan/error_handler.rb")).toBe("Dhan::ErrorHandler");
    expect(classNameFromFile("app/controllers/concerns/authentication.rb")).toBe("Authentication");
    expect(classNameFromFile("app/models/concerns/auditable.rb")).toBe("Auditable");
    expect(classNameFromFile("app/concerns/retryable.rb")).toBe("Retryable");

    expect(nodeIdentityFromPath("app/services/concerns/dhanhq_error_handler.rb")).toEqual({
      id: "concern:DhanhqErrorHandler",
      kind: "concern",
      label: "DhanhqErrorHandler",
    });

    const markdown = [
      "# Feature Analysis: dhanhq",
      "",
      "## Services (1)",
      "- `app/services/concerns/dhanhq_error_handler.rb` (153 lines)",
      "  Called by: `app/services/dhan/client.rb`",
    ].join("\n");
    const graph = parseAnalyzeFeatureOutput(markdown, CTX);
    const concernNode = graph.nodes.find((n) => n.file === "app/services/concerns/dhanhq_error_handler.rb");
    expect(concernNode?.id).toBe("concern:DhanhqErrorHandler");
    expect(concernNode?.kind).toBe("concern");
    expect(concernNode?.label).toBe("DhanhqErrorHandler");
    expect(
      graph.edges.some(
        (e) => e.source === "service:Dhan::Client" && e.target === "concern:DhanhqErrorHandler" && e.kind === "calls"
      )
    ).toBe(true);
  });

  it("maps gem lib paths to namespaced constant nodes and keeps specs as test nodes", () => {
    expect(nodeIdentityFromPath("lib/shop.rb")).toEqual({ id: "service:Shop", kind: "service", label: "Shop" });
    expect(nodeIdentityFromPath("lib/shop/cart.rb")).toEqual({ id: "service:Shop::Cart", kind: "service", label: "Shop::Cart" });
    expect(nodeIdentityFromPath("lib/shop/pricing/calculator.rb")).toEqual({
      id: "service:Shop::Pricing::Calculator",
      kind: "service",
      label: "Shop::Pricing::Calculator",
    });
    expect(nodeIdentityFromPath("spec/shop/cart_spec.rb")).toEqual({
      id: "test:spec/shop/cart_spec.rb",
      kind: "test",
      label: "spec/shop/cart_spec.rb",
    });
  });
});
