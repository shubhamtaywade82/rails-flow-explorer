import { readFileSync } from "node:fs";
import path from "node:path";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FeatureGraph, GraphEdge } from "@rails-flow-explorer/graph-core";
import { resetClientSession } from "../src/api/client.js";
import { App } from "../src/App.js";
import { InspectorDrawer } from "../src/components/InspectorDrawer.js";
import { EDGE_COLORS, buildFlowLayout } from "../src/layout/dagreLayout.js";
import { QUALITY_REPORT, UNUSED_NODE } from "./qualityFixture.js";

const MOCK_REPOS = {
  repos: [
    {
      id: "repo-1",
      name: "sentinel-vault",
      path: "/repos/sentinel-vault",
      branch: "main",
      revision: "abc1234",
      updatedAt: "2026-12-04T00:00:00.000Z",
    },
  ],
};

const MOCK_GRAPH_RESPONSE = {
  cached: false,
  graph: {
    repository: "/repos/sentinel-vault",
    revision: "abc1234",
    query: "secret",
    generatedAt: "2026-12-04T00:00:00.000Z",
    providers: ["rails-ai-context"],
    nodes: [
      {
        id: "route:POST:/api/v1/secrets",
        kind: "route",
        label: "POST /api/v1/secrets",
        file: "config/routes.rb",
        metadata: {},
        evidence: [{ provider: "rails-ai-context", kind: "rails_metadata", description: "Route entry" }],
      },
      {
        id: "service:Secrets::WriteVersion",
        kind: "service",
        label: "Secrets::WriteVersion",
        file: "app/services/secrets/write_version.rb",
        startLine: 1,
        endLine: 40,
        metadata: {},
        evidence: [
          {
            provider: "rails-ai-context",
            kind: "static_analysis",
            file: "app/services/secrets/write_version.rb",
            description: "Service object",
          },
        ],
      },
    ],
    edges: [
      {
        id: "e1",
        source: "route:POST:/api/v1/secrets",
        target: "service:Secrets::WriteVersion",
        kind: "calls",
        confidence: "inferred",
        evidence: [{ provider: "rails-ai-context", kind: "static_analysis", description: "Controller calls service" }],
      },
    ],
  },
  sequenceSteps: [
    {
      order: 1,
      edgeId: "e1",
      fromNodeId: "route:POST:/api/v1/secrets",
      fromLabel: "POST /api/v1/secrets",
      toNodeId: "service:Secrets::WriteVersion",
      toLabel: "Secrets::WriteVersion",
      edgeKind: "calls",
      confidence: "inferred",
      description: "Controller calls service",
    },
  ],
  impact: null,
};

const MOCK_SOURCE = {
  file: "app/services/secrets/write_version.rb",
  totalLines: 3,
  startLine: 1,
  endLine: 3,
  lines: [
    { number: 1, content: "module Secrets" },
    { number: 2, content: "  module WriteVersion" },
    { number: 3, content: "  end" },
  ],
};

describe("Rails Flow Explorer UI", () => {
  afterEach(() => {
    cleanup();
    resetClientSession();
    window.history.replaceState(null, "", "/");
    vi.unstubAllGlobals();
  });

  it("loads repository, renders modes, switches to Sequence View, and inspects node source", async () => {
    const seenTokens: Array<string | null> = [];
    const fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const tokenHeader = new Headers(init?.headers).get("x-rfe-token");
      if (url.endsWith("/api/session")) {
        return new Response(JSON.stringify({ token: "rfe-test-token" }), { status: 200 });
      }
      if (url.includes("/api/repos/repo-1/source")) {
        seenTokens.push(tokenHeader);
        return new Response(JSON.stringify(MOCK_SOURCE), { status: 200 });
      }
      if (url.includes("/api/repos/repo-1/graph")) {
        seenTokens.push(tokenHeader);
        return new Response(JSON.stringify(MOCK_GRAPH_RESPONSE), { status: 200 });
      }
      if (url.endsWith("/api/repos")) {
        seenTokens.push(tokenHeader);
        return new Response(JSON.stringify(MOCK_REPOS), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    });

    vi.stubGlobal("fetch", fetchSpy);

    render(<App />);

    await waitFor(() => {
      expect(
        screen.getAllByText("Secrets::WriteVersion").some((el) => el.classList.contains("rails-node-label"))
      ).toBe(true);
    });

    const nodeLabel = screen
      .getAllByText("Secrets::WriteVersion")
      .find((el) => el.classList.contains("rails-node-label"));
    expect(nodeLabel).toBeDefined();
    fireEvent.click(nodeLabel!);
    await waitFor(() => {
      expect(screen.getByText("module Secrets")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Sequence View" }));
    await waitFor(() => {
      expect(screen.getByText("Inferred Flow")).toBeInTheDocument();
      expect(screen.getByText("Controller calls service")).toBeInTheDocument();
    });

    vi.unstubAllGlobals();
  });

  it("supports theme toggle, collapsible drawers, Add Repo popover, focus clearing, and safe reindex", async () => {
    const fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/repos/repo-1/reindex") && init?.method === "POST") {
        return new Response(JSON.stringify({ error: "Reindex failed" }), { status: 500 });
      }
      if (url.includes("/api/repos/repo-1/source")) {
        return new Response(JSON.stringify(MOCK_SOURCE), { status: 200 });
      }
      if (url.includes("/api/repos/repo-1/graph")) {
        return new Response(JSON.stringify(MOCK_GRAPH_RESPONSE), { status: 200 });
      }
      if (url.includes("/api/repos/discover")) {
        return new Response(
          JSON.stringify({
            root: "~/projects",
            discovered: [
              {
                name: "algo-scalper",
                path: "/repos/algo-scalper",
                branch: "main",
                revision: "cafebabe",
                alreadyRegistered: false,
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/api/repos") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            id: "repo-2",
            name: "demo-app",
            path: "/repos/demo-app",
            branch: "main",
            revision: "def5678",
            updatedAt: "2026-12-04T01:00:00.000Z",
          }),
          { status: 201 }
        );
      }
      if (url.endsWith("/api/repos")) {
        return new Response(JSON.stringify(MOCK_REPOS), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    });

    vi.stubGlobal("fetch", fetchSpy);
    localStorage.clear();

    render(<App />);
    await waitFor(() => {
      expect(
        screen.getAllByText("Secrets::WriteVersion").some((el) => el.classList.contains("rails-node-label"))
      ).toBe(true);
    });

    const workbench = document.querySelector(".workbench");
    expect(workbench?.getAttribute("data-theme")).toBe("dark");

    const themeBtn = screen.getByRole("button", { name: "Toggle theme" });
    fireEvent.click(themeBtn);
    expect(workbench?.getAttribute("data-theme")).toBe("light");

    const filtersToggle = screen.getByRole("button", { name: "Toggle filters" });
    fireEvent.click(filtersToggle);
    expect(filtersToggle).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(screen.getByRole("button", { name: "Add Repo" }));
    const scanInput = screen.getByLabelText("Scan directory");
    fireEvent.change(scanInput, { target: { value: "~/projects" } });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Scan" })).not.toBeDisabled();
    });
    fireEvent.click(screen.getByRole("button", { name: "Scan" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /algo-scalper/ })).toBeInTheDocument();
    });
    fireEvent.change(screen.getByPlaceholderText("/path/to/rails-app"), {
      target: { value: "/repos/demo-app" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Register" }));
    await waitFor(() => {
      expect(screen.getByRole("option", { name: /demo-app/ })).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText("Repository"), { target: { value: "repo-1" } });
    await waitFor(() => {
      const nodeLabel = screen
        .getAllByText("Secrets::WriteVersion")
        .find((el) => el.classList.contains("rails-node-label"));
      expect(nodeLabel).toBeDefined();
    });
    const nodeLabel = screen
      .getAllByText("Secrets::WriteVersion")
      .find((el) => el.classList.contains("rails-node-label"));
    fireEvent.click(nodeLabel!);
    fireEvent.click(screen.getByRole("button", { name: "Analyze Impact" }));
    await waitFor(() => {
      expect(screen.getByText(/Focused: Secrets::WriteVersion/)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "Clear focus" }));
    expect(screen.queryByText(/Focused: Secrets::WriteVersion/)).not.toBeInTheDocument();

    const reindexBtn = screen.getByRole("button", { name: "Reindex" });
    await waitFor(() => expect(reindexBtn).not.toBeDisabled());
    fireEvent.click(reindexBtn);
    await waitFor(() => {
      expect(screen.getByText("Reindex failed")).toBeInTheDocument();
    });
  });

  it("renders 15-kind badges, dims unrelated nodes, toggles LR/TB layout, and shows Impact Blast Radius", async () => {
    const graphWithThird = {
      ...MOCK_GRAPH_RESPONSE,
      graph: {
        ...MOCK_GRAPH_RESPONSE.graph,
        nodes: [
          ...MOCK_GRAPH_RESPONSE.graph.nodes,
          {
            id: "table:vault_secrets",
            kind: "database_table",
            label: "vault_secrets",
            file: "db/schema.rb",
            metadata: {},
            evidence: [],
          },
        ],
      },
      impact: {
        focusNodeId: "service:Secrets::WriteVersion",
        directCallers: [MOCK_GRAPH_RESPONSE.graph.nodes[0]],
        transitiveCallers: [],
        dataDependents: [
          {
            id: "model:VaultSecret",
            kind: "model",
            label: "VaultSecret",
            metadata: {},
            evidence: [],
          },
        ],
        relatedTests: [
          {
            id: "test:spec/services/write_version_spec.rb",
            kind: "test",
            label: "spec/services/write_version_spec.rb",
            file: "spec/services/write_version_spec.rb",
            metadata: {},
            evidence: [],
          },
        ],
        graph: MOCK_GRAPH_RESPONSE.graph,
      },
    };

    const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/repos/repo-1/source")) {
        return new Response(JSON.stringify(MOCK_SOURCE), { status: 200 });
      }
      if (url.includes("/api/repos/repo-1/graph")) {
        return new Response(JSON.stringify(graphWithThird), { status: 200 });
      }
      if (url.endsWith("/api/repos")) {
        return new Response(JSON.stringify(MOCK_REPOS), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    });

    vi.stubGlobal("fetch", fetchSpy);
    render(<App />);

    await waitFor(() => {
      expect(
        screen.getAllByText("vault_secrets").some((el) => el.classList.contains("rails-node-label"))
      ).toBe(true);
    });

    expect(screen.getAllByText("Database Table").length).toBeGreaterThan(0);

    const layoutBtn = screen.getByRole("button", { name: "Toggle layout direction" });
    expect(layoutBtn).toHaveTextContent("LR");
    fireEvent.click(layoutBtn);
    expect(layoutBtn).toHaveTextContent("TB");
    expect(screen.getByRole("button", { name: "Fit Graph" })).toBeInTheDocument();

    const targetLabel = screen
      .getAllByText("Secrets::WriteVersion")
      .find((el) => el.classList.contains("rails-node-label"));
    fireEvent.click(targetLabel!);

    const unrelatedNode = screen
      .getAllByText("vault_secrets")
      .find((el) => el.classList.contains("rails-node-label"))
      ?.closest(".rails-node");
    expect(unrelatedNode).toHaveClass("is-dimmed");

    expect(screen.getByText("Impact Blast Radius")).toBeInTheDocument();
    expect(screen.getByText(/Direct Callers/i)).toBeInTheDocument();
    expect(screen.getByText(/Data & Schema Links/i)).toBeInTheDocument();
    expect(screen.getByText("spec/services/write_version_spec.rb")).toBeInTheDocument();
  });

  it("supports symbol quick-jump, Only/All component filters, path swap/feedback, and sequence stepper", async () => {
    const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/repos/repo-1/path")) {
        return new Response(JSON.stringify({ path: [] }), { status: 200 });
      }
      if (url.includes("/api/repos/repo-1/source")) {
        return new Response(JSON.stringify(MOCK_SOURCE), { status: 200 });
      }
      if (url.includes("/api/repos/repo-1/graph")) {
        return new Response(JSON.stringify(MOCK_GRAPH_RESPONSE), { status: 200 });
      }
      if (url.endsWith("/api/repos")) {
        return new Response(JSON.stringify(MOCK_REPOS), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    });

    vi.stubGlobal("fetch", fetchSpy);
    render(<App />);

    await waitFor(() => {
      expect(
        screen.getAllByText("Secrets::WriteVersion").some((el) => el.classList.contains("rails-node-label"))
      ).toBe(true);
    });

    const rail = screen.getByRole("tablist", { name: "Sidebar panels" });
    expect(within(rail).getByRole("tab", { name: "Symbols" })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByText("Graph Telemetry")).toBeNull();

    const symbolInput = screen.getByLabelText("Filter symbols in graph");
    fireEvent.change(symbolInput, { target: { value: "WriteVersion" } });
    fireEvent.click(screen.getByRole("button", { name: /Jump to Secrets::WriteVersion/ }));
    await waitFor(() => {
      expect(screen.getByText("module Secrets")).toBeInTheDocument();
    });

    fireEvent.click(within(rail).getByRole("tab", { name: "Filters" }));
    expect(screen.queryByLabelText("Filter symbols in graph")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Only Service" }));
    expect(
      screen.queryAllByText("POST /api/v1/secrets").find((el) => el.classList.contains("rails-node-label"))
    ).toBeUndefined();
    fireEvent.click(screen.getByRole("button", { name: "All" }));
    expect(
      screen.getAllByText("POST /api/v1/secrets").find((el) => el.classList.contains("rails-node-label"))
    ).toBeDefined();

    fireEvent.click(within(rail).getByRole("tab", { name: "Path" }));
    fireEvent.change(screen.getByLabelText("Path start symbol"), {
      target: { value: "route:POST:/api/v1/secrets" },
    });
    const targetSelect = screen.getByLabelText("Path target symbol") as HTMLSelectElement;
    const targetValues = [...targetSelect.options].map((o) => o.value).filter(Boolean);
    expect(targetValues).toEqual(["service:Secrets::WriteVersion"]);

    fireEvent.change(targetSelect, {
      target: { value: "service:Secrets::WriteVersion" },
    });
    const swapBtn = screen.getByRole("button", { name: "Swap path symbols" });
    expect(swapBtn).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Highlight Path" }));
    await waitFor(() => {
      expect(screen.queryByText(/No directed path found/)).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Sequence View" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Next step" })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "Next step" }));
    expect(screen.getByText("Step 1 of 1")).toBeInTheDocument();
  });

  it("renders inspector overview, readable relationships, source copy, and evidence file jump", async () => {
    const writeText = vi.fn(async () => {});
    Object.assign(navigator, { clipboard: { writeText } });

    const seenTokens: Array<string | null> = [];
    const fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const tokenHeader = new Headers(init?.headers).get("x-rfe-token");
      if (url.endsWith("/api/session")) {
        return new Response(JSON.stringify({ token: "rfe-test-token" }), { status: 200 });
      }
      if (url.includes("/api/repos/repo-1/source")) {
        seenTokens.push(tokenHeader);
        return new Response(JSON.stringify(MOCK_SOURCE), { status: 200 });
      }
      if (url.includes("/api/repos/repo-1/graph")) {
        seenTokens.push(tokenHeader);
        return new Response(JSON.stringify(MOCK_GRAPH_RESPONSE), { status: 200 });
      }
      if (url.endsWith("/api/repos")) {
        seenTokens.push(tokenHeader);
        return new Response(JSON.stringify(MOCK_REPOS), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    });

    vi.stubGlobal("fetch", fetchSpy);
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText("Graph Overview")).toBeInTheDocument();
      expect(screen.getByText("Key Entrypoints")).toBeInTheDocument();
    });

    const nodeLabel = screen
      .getAllByText("Secrets::WriteVersion")
      .find((el) => el.classList.contains("rails-node-label"));
    fireEvent.click(nodeLabel!);

    await waitFor(() => {
      expect(screen.getByText("L1–3 / 3")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Copy source" }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith("module Secrets\n  module WriteVersion\n  end");
    });

    fireEvent.click(screen.getByRole("button", { name: "relationships" }));
    expect(screen.getByText("No outgoing dependencies.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /calls ← POST \/api\/v1\/secrets/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "evidence" }));
    fireEvent.click(screen.getByRole("button", { name: /Open app\/services\/secrets\/write_version\.rb/ }));
    await waitFor(() => {
      expect(screen.getByText("L1–3 / 3")).toBeInTheDocument();
    });
  });

  it("renders provider badges, canvas stats overlay, metadata tab, grouped navigator, and MCP trace console", async () => {
    const seenTokens: Array<string | null> = [];
    const fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const tokenHeader = new Headers(init?.headers).get("x-rfe-token");
      if (url.endsWith("/api/session")) {
        return new Response(JSON.stringify({ token: "rfe-test-token" }), { status: 200 });
      }
      if (url.includes("/api/repos/repo-1/source")) {
        seenTokens.push(tokenHeader);
        return new Response(JSON.stringify(MOCK_SOURCE), { status: 200 });
      }
      if (url.includes("/api/repos/repo-1/graph")) {
        seenTokens.push(tokenHeader);
        return new Response(JSON.stringify(MOCK_GRAPH_RESPONSE), { status: 200 });
      }
      if (url.endsWith("/api/repos")) {
        seenTokens.push(tokenHeader);
        return new Response(JSON.stringify(MOCK_REPOS), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchSpy);

    render(<App />);

    await waitFor(() => {
      const stats = screen.getByLabelText("Canvas statistics");
      expect(within(stats).getByText("Files")).toBeInTheDocument();
      expect(within(stats).getByText("Symbols")).toBeInTheDocument();
      expect(within(stats).getByText("Data")).toBeInTheDocument();
      expect(within(stats).getByText("Edges")).toBeInTheDocument();
      expect(screen.getAllByText("rails").some((el) => el.classList.contains("provider-badge"))).toBe(true);
    });

    const navigator = screen.getByLabelText("Component navigator");
    expect(within(navigator).getByText("Entry points")).toBeInTheDocument();
    expect(within(navigator).getByText("Services")).toBeInTheDocument();

    const nodeLabel = screen
      .getAllByText("Secrets::WriteVersion")
      .find((el) => el.classList.contains("rails-node-label"));
    fireEvent.click(nodeLabel!);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "metadata" })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "metadata" }));
    const inspector = screen.getByLabelText("Selection inspector");
    expect(within(inspector).getByText("service:Secrets::WriteVersion")).toBeInTheDocument();
    expect(within(inspector).getByText("/repos/sentinel-vault")).toBeInTheDocument();
    expect(within(inspector).getByText("abc1234")).toBeInTheDocument();

    const traceConsole = screen.getByLabelText("MCP Trace console");
    const traceToggle = within(traceConsole).getByRole("button", { name: /MCP Trace/ });
    expect(traceToggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(traceToggle);
    expect(traceToggle).toHaveAttribute("aria-expanded", "true");
    expect(within(traceConsole).getByText(/graph\.query/)).toBeInTheDocument();
    fireEvent.click(within(traceConsole).getByRole("button", { name: "Clear" }));
    expect(within(traceConsole).getByText(/No trace events/)).toBeInTheDocument();
    expect(seenTokens.length).toBeGreaterThan(0);
    expect(seenTokens.every((t) => t === "rfe-test-token")).toBe(true);
  });

  it("cancels superseded graph fetches and ignores stale out-of-order responses", async () => {
    let resolveSlowFirst!: (res: Response) => void;
    const firstSignals: Array<AbortSignal | undefined> = [];
    const slowFirstPromise = new Promise<Response>((resolve) => {
      resolveSlowFirst = resolve;
    });

    const freshPayload = {
      ...MOCK_GRAPH_RESPONSE,
      graph: {
        ...MOCK_GRAPH_RESPONSE.graph,
        query: "billing",
        nodes: [
          {
            id: "service:Billing::Charge",
            kind: "service",
            label: "Billing::Charge",
            file: "app/services/billing/charge.rb",
            metadata: {},
            evidence: [{ provider: "rails-ai-context", kind: "static_analysis", description: "Billing" }],
          },
        ],
        edges: [],
      },
      sequenceSteps: [],
    };
    const stalePayload = {
      ...MOCK_GRAPH_RESPONSE,
      graph: {
        ...MOCK_GRAPH_RESPONSE.graph,
        query: "secret",
        nodes: [
          {
            id: "service:Stale::OldResult",
            kind: "service",
            label: "Stale::OldResult",
            file: "app/services/stale/old_result.rb",
            metadata: {},
            evidence: [],
          },
        ],
        edges: [],
      },
      sequenceSteps: [],
    };

    const fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/session")) return new Response(JSON.stringify({ token: "t" }), { status: 200 });
      if (url.endsWith("/api/repos")) return new Response(JSON.stringify(MOCK_REPOS), { status: 200 });
      if (url.includes("/api/repos/repo-1/graph") && url.includes("q=secret")) {
        firstSignals.push(init?.signal ?? undefined);
        return slowFirstPromise;
      }
      if (url.includes("/api/repos/repo-1/graph") && url.includes("q=billing")) {
        return new Response(JSON.stringify(freshPayload), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchSpy);

    render(<App />);

    const searchInput = await screen.findByLabelText("Feature query");
    fireEvent.change(searchInput, { target: { value: "billing" } });
    fireEvent.submit(searchInput.closest("form")!);

    await waitFor(() => {
      expect(screen.getAllByText("Billing::Charge").some((el) => el.classList.contains("rails-node-label"))).toBe(true);
    });
    expect(firstSignals[0]?.aborted).toBe(true);

    resolveSlowFirst(new Response(JSON.stringify(stalePayload), { status: 200 }));
    await waitFor(() => {
      expect(screen.queryByText("Stale::OldResult")).toBeNull();
      expect(screen.getAllByText("Billing::Charge").some((el) => el.classList.contains("rails-node-label"))).toBe(true);
    });
  });

  it("hydrates repo, query, mode, and focus from deep-link URL search params", async () => {
    window.history.replaceState(null, "", "/?repo=repo-2&query=billing&mode=call_graph&focus=service:Billing::Charge");
    const requestedGraphUrls: string[] = [];
    const twoRepos = {
      repos: [
        ...MOCK_REPOS.repos,
        { id: "repo-2", name: "billing-api", path: "/repos/billing-api", branch: "main", revision: "xyz987", updatedAt: "2026-12-04T00:00:00.000Z" },
      ],
    };
    const billingGraph = {
      ...MOCK_GRAPH_RESPONSE,
      graph: {
        ...MOCK_GRAPH_RESPONSE.graph,
        repository: "/repos/billing-api",
        query: "billing",
        nodes: [{ id: "service:Billing::Charge", kind: "service", label: "Billing::Charge", metadata: {}, evidence: [] }],
        edges: [],
      },
      sequenceSteps: [],
    };
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/api/session")) return new Response(JSON.stringify({ token: "t" }), { status: 200 });
      if (url.endsWith("/api/repos")) return new Response(JSON.stringify(twoRepos), { status: 200 });
      if (url.includes("/api/repos/repo-2/graph")) {
        requestedGraphUrls.push(url);
        return new Response(JSON.stringify(billingGraph), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    }));

    render(<App />);
    await waitFor(() => {
      expect(requestedGraphUrls.length).toBeGreaterThan(0);
    });
    expect(requestedGraphUrls[0]).toContain("q=billing");
    expect(requestedGraphUrls[0]).toContain("mode=call_graph");
    expect(requestedGraphUrls[0]).toContain("focus=service%3ABilling%3A%3ACharge");
  });

  it("applies Signal Box and Ruby Vellum design tokens, bundled IBM Plex fonts, and signal-locked layout", () => {
    expect(EDGE_COLORS).toEqual({
      explicit: "#2bb8a6",
      inferred: "#e09b3d",
      observed: "#38bdf8",
    });

    const layout = buildFlowLayout({
      graph: {
        ...MOCK_GRAPH_RESPONSE.graph,
        nodes: [
          ...MOCK_GRAPH_RESPONSE.graph.nodes,
          { id: "model:Unrelated", kind: "model", label: "Unrelated", metadata: {}, evidence: [] },
        ],
        edges: [
          ...MOCK_GRAPH_RESPONSE.graph.edges,
          { id: "e2", source: "model:Unrelated", target: "model:Unrelated", kind: "calls", confidence: "explicit", evidence: [] },
        ],
      },
      visibleKinds: new Set(["route", "service", "model"]),
      visibleConfidence: new Set(["explicit", "inferred", "observed"]),
      highlightedNodeIds: new Set(),
      selectedNodeId: "route:POST:/api/v1/secrets",
    });
    const dimmedEdge = layout.edges.find((e) => e.id === "e2");
    expect(dimmedEdge?.style?.opacity).toBe(0.25);

    const css = readFileSync(path.resolve(process.cwd(), "src/styles.css"), "utf8");
    expect(css).toContain("--bg-canvas: #15181e;");
    expect(css).toContain("--bg-canvas: #f5f6f8;");
    expect(css).toContain("--accent: #a91d3a;");
    expect(css).not.toContain("text-transform: uppercase;");
    expect(css).not.toContain("var(--border)");
    expect(css).not.toContain("var(--bg-panel)");

    const pkg = JSON.parse(readFileSync(path.resolve(process.cwd(), "package.json"), "utf8")) as {
      dependencies: Record<string, string>;
    };
    expect(pkg.dependencies["@fontsource/ibm-plex-sans"]).toBeDefined();
    expect(pkg.dependencies["@fontsource/ibm-plex-mono"]).toBeDefined();

    const mainTsx = readFileSync(path.resolve(process.cwd(), "src/main.tsx"), "utf8");
    expect(mainTsx).toContain("@fontsource/ibm-plex-sans");
    expect(mainTsx).toContain("@fontsource/ibm-plex-mono");
  });

  it("unifies header with sentence-case brand and opens Command Palette on Cmd/Ctrl+K", async () => {
    const requestedQueries: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/api/session")) return new Response(JSON.stringify({ token: "t" }), { status: 200 });
        if (url.endsWith("/api/repos")) return new Response(JSON.stringify(MOCK_REPOS), { status: 200 });
        if (url.includes("/api/repos/repo-1/source")) return new Response(JSON.stringify(MOCK_SOURCE), { status: 200 });
        if (url.includes("/api/repos/repo-1/graph")) {
          requestedQueries.push(url);
          return new Response(JSON.stringify(MOCK_GRAPH_RESPONSE), { status: 200 });
        }
        return new Response("{}", { status: 404 });
      })
    );

    render(<App />);
    await waitFor(() => {
      expect(screen.getAllByText("Secrets::WriteVersion").some((el) => el.classList.contains("rails-node-label"))).toBe(true);
    });

    expect(screen.queryByText("RAILS FLOW EXPLORER")).toBeNull();
    expect(screen.getByText("Rails Flow Explorer")).toBeInTheDocument();
    expect(document.querySelector(".mode-bar")).toBeNull();

    const header = document.querySelector("header.topbar") as HTMLElement;
    expect(within(header).getByRole("navigation", { name: "Explorer modes" })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const dialog = screen.getByRole("dialog", { name: "Command palette" });
    const paletteInput = within(dialog).getByLabelText("Command palette search");
    fireEvent.change(paletteInput, { target: { value: "WriteVersion" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /Secrets::WriteVersion/ }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Command palette" })).toBeNull();
      expect(screen.getByText("module Secrets")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Command palette" }));
    const reopened = screen.getByRole("dialog", { name: "Command palette" });
    fireEvent.click(within(reopened).getByRole("button", { name: /Explore query: routes/i }));
    await waitFor(() => {
      expect(requestedQueries.some((u) => u.includes("q=routes"))).toBe(true);
    });
  });

  it("renders unified canvas dock, source line-range highlights, Edge colon label, sequence actors, and onboarding presets", async () => {
    const requestedQueries: string[] = [];
    const customGraph = {
      ...MOCK_GRAPH_RESPONSE,
      graph: {
        ...MOCK_GRAPH_RESPONSE.graph,
        nodes: [
          MOCK_GRAPH_RESPONSE.graph.nodes[0],
          {
            ...MOCK_GRAPH_RESPONSE.graph.nodes[1],
            startLine: 2,
            endLine: 2,
          },
        ],
      },
    };
    const emptyGraph = {
      ...MOCK_GRAPH_RESPONSE,
      graph: { ...MOCK_GRAPH_RESPONSE.graph, query: "missing", nodes: [], edges: [] },
      sequenceSteps: [],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/api/session")) return new Response(JSON.stringify({ token: "t" }), { status: 200 });
        if (url.endsWith("/api/repos")) return new Response(JSON.stringify(MOCK_REPOS), { status: 200 });
        if (url.includes("/api/repos/repo-1/source")) return new Response(JSON.stringify(MOCK_SOURCE), { status: 200 });
        if (url.includes("/api/repos/repo-1/graph")) {
          requestedQueries.push(url);
          if (url.includes("q=missing")) return new Response(JSON.stringify(emptyGraph), { status: 200 });
          return new Response(JSON.stringify(customGraph), { status: 200 });
        }
        return new Response("{}", { status: 404 });
      })
    );

    render(<App />);
    await waitFor(() => {
      expect(screen.getAllByText("Secrets::WriteVersion").some((el) => el.classList.contains("rails-node-label"))).toBe(true);
    });

    const dock = document.querySelector(".canvas-dock");
    expect(dock).not.toBeNull();
    expect(dock?.querySelector(".react-flow__controls")).not.toBeNull();
    expect(dock?.querySelector(".legend-strip")).not.toBeNull();

    const nodeLabel = screen.getAllByText("Secrets::WriteVersion").find((el) => el.classList.contains("rails-node-label"));
    fireEvent.click(nodeLabel!);
    await waitFor(() => {
      expect(screen.getByText("module WriteVersion")).toBeInTheDocument();
    });
    const highlightedRows = document.querySelectorAll(".source-line.is-highlighted-line");
    expect(highlightedRows.length).toBe(1);
    expect(highlightedRows[0]?.textContent).toContain("module WriteVersion");

    fireEvent.click(screen.getByRole("button", { name: "Sequence View" }));
    await waitFor(() => {
      expect(screen.getByLabelText("Sequence actors")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Feature Flow" }));
    const queryInput = screen.getByLabelText("Feature query");
    fireEvent.change(queryInput, { target: { value: "missing" } });
    fireEvent.submit(queryInput.closest("form")!);
    await waitFor(() => {
      expect(screen.getByLabelText("Starter queries")).toBeInTheDocument();
    });
    fireEvent.click(within(screen.getByLabelText("Starter queries")).getByRole("button", { name: "routes" }));
    await waitFor(() => {
      expect(requestedQueries.some((u) => u.includes("q=routes"))).toBe(true);
    });

    cleanup();
    render(
      <InspectorDrawer
        graph={MOCK_GRAPH_RESPONSE.graph as FeatureGraph}
        selectedNode={null}
        selectedEdge={MOCK_GRAPH_RESPONSE.graph.edges[0] as GraphEdge}
        source={null}
        sourceError={null}
        onSelectNodeId={() => {}}
        onFocusCallGraph={() => {}}
        onFocusImpact={() => {}}
        onOpenEvidenceFile={() => {}}
        onClose={() => {}}
      />
    );
    expect(screen.getByText("Edge: calls")).toBeInTheDocument();
    expect(screen.queryByText(/Edge ·/)).toBeNull();
  });

  it("opens the whole-app Quality view, caches and refreshes it, and jumps from a finding to its graph node", async () => {
    const qualityUrls: string[] = [];
    const graphUrls: string[] = [];
    const routesGraph = {
      ...MOCK_GRAPH_RESPONSE,
      graph: {
        ...MOCK_GRAPH_RESPONSE.graph,
        query: "routes",
        nodes: [...MOCK_GRAPH_RESPONSE.graph.nodes, UNUSED_NODE],
      },
      sequenceSteps: [],
    };
    const unusedSource = {
      file: "app/services/unused_service.rb",
      totalLines: 6,
      startLine: 1,
      endLine: 6,
      lines: [
        { number: 1, content: "module Billing" },
        { number: 2, content: "  class UnusedService" },
        { number: 3, content: "    def call" },
        { number: 4, content: "    end" },
        { number: 5, content: "  end" },
        { number: 6, content: "end" },
      ],
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/api/session")) return new Response(JSON.stringify({ token: "t" }), { status: 200 });
        if (url.endsWith("/api/repos")) return new Response(JSON.stringify(MOCK_REPOS), { status: 200 });
        if (url.includes("/api/repos/repo-1/quality")) {
          qualityUrls.push(url);
          return new Response(JSON.stringify(QUALITY_REPORT), { status: 200 });
        }
        if (url.includes("/api/repos/repo-1/source")) {
          return new Response(JSON.stringify(unusedSource), { status: 200 });
        }
        if (url.includes("/api/repos/repo-1/graph")) {
          graphUrls.push(url);
          return new Response(JSON.stringify(url.includes("q=routes") ? routesGraph : MOCK_GRAPH_RESPONSE), { status: 200 });
        }
        return new Response("{}", { status: 404 });
      })
    );

    render(<App />);
    await waitFor(() => {
      expect(screen.getAllByText("Secrets::WriteVersion").some((el) => el.classList.contains("rails-node-label"))).toBe(true);
    });

    fireEvent.click(screen.getByRole("button", { name: "Quality" }));
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Quality analysis" })).toBeInTheDocument();
    });
    expect(qualityUrls.length).toBe(1);
    expect(new URL(qualityUrls[0]!, "http://localhost").searchParams.get("q")).toBe("routes");
    expect(screen.queryByLabelText("Feature query")).toBeNull();
    expect(screen.getByText("Whole-app quality analysis")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Refresh analysis" }));
    await waitFor(() => expect(qualityUrls.length).toBe(2));
    expect(new URL(qualityUrls[1]!, "http://localhost").searchParams.get("refresh")).toBe("1");

    fireEvent.click(screen.getByLabelText("Include undocumented patterns"));
    await waitFor(() => expect(qualityUrls.length).toBe(3));
    expect(new URL(qualityUrls[2]!, "http://localhost").searchParams.get("includeUndocumented")).toBe("1");

    fireEvent.click(screen.getByRole("button", { name: "Feature Flow" }));
    expect(screen.queryByRole("heading", { name: "Quality analysis" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Quality" }));
    expect(await screen.findByRole("heading", { name: "Quality analysis" })).toBeInTheDocument();
    expect(qualityUrls.length).toBe(3);

    fireEvent.click(screen.getAllByRole("button", { name: "View node" })[0]!);
    await waitFor(() => {
      expect(screen.getByText("class UnusedService")).toBeInTheDocument();
    });
    expect(screen.queryByRole("heading", { name: "Quality analysis" })).toBeNull();
    const routesRequest = graphUrls.find((url) => url.includes("q=routes"));
    expect(routesRequest).toBeDefined();
    expect(routesRequest).toContain("mode=feature_flow");
    expect(routesRequest).not.toContain("focus=");
  });
  it("retries a GET once after a network error so a reset connection does not surface as a failure", async () => {
    let repoCalls = 0;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/api/session")) return new Response(JSON.stringify({ token: "t" }), { status: 200 });
      if (url.includes("/graph")) return new Response(JSON.stringify(MOCK_GRAPH_RESPONSE), { status: 200 });
      if (url.endsWith("/api/repos")) {
        repoCalls += 1;
        if (repoCalls === 1) throw new TypeError("Failed to fetch");
        return new Response(JSON.stringify(MOCK_REPOS), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    }));
    render(<App />);
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Repository" })).toHaveValue("repo-1"));
    expect(repoCalls).toBe(2);
    expect(screen.queryByText("Failed to fetch")).toBeNull();
  });

  it("shows the server message and drops the previous repo's graph when a repo switch fails", async () => {
    const repos = { repos: [MOCK_REPOS.repos[0]!, { ...MOCK_REPOS.repos[0]!, id: "repo-2", name: "gone-app", path: "/repos/gone" }] };
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/api/session")) return new Response(JSON.stringify({ token: "t" }), { status: 200 });
      if (url.includes("/api/repos/repo-2/")) {
        return new Response(JSON.stringify({ error: "Internal Server Error", message: "Repository directory no longer exists: /repos/gone" }), { status: 500 });
      }
      if (url.includes("/api/repos/repo-1/graph")) return new Response(JSON.stringify(MOCK_GRAPH_RESPONSE), { status: 200 });
      if (url.endsWith("/api/repos")) return new Response(JSON.stringify(repos), { status: 200 });
      return new Response("{}", { status: 404 });
    }));
    render(<App />);
    await waitFor(() => expect(screen.getAllByText("Secrets::WriteVersion").length).toBeGreaterThan(0));
    fireEvent.change(screen.getByRole("combobox", { name: "Repository" }), { target: { value: "repo-2" } });
    await waitFor(() => expect(screen.getByText(/Repository directory no longer exists/)).toBeInTheDocument());
    expect(screen.queryAllByText("Secrets::WriteVersion").filter((el) => el.classList.contains("rails-node-label"))).toHaveLength(0);
  });
  it("says the query matched nothing when a repository is open but the graph is empty", async () => {
    const emptyGraph = { ...MOCK_GRAPH_RESPONSE, graph: { ...MOCK_GRAPH_RESPONSE.graph, nodes: [], edges: [] }, sequenceSteps: [] };
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/api/session")) return new Response(JSON.stringify({ token: "t" }), { status: 200 });
      if (url.includes("/graph")) return new Response(JSON.stringify(emptyGraph), { status: 200 });
      if (url.endsWith("/api/repos")) return new Response(JSON.stringify(MOCK_REPOS), { status: 200 });
      return new Response("{}", { status: 404 });
    }));
    render(<App />);
    await waitFor(() => expect(screen.getByText(/No matches for this query/)).toBeInTheDocument());
    expect(screen.queryByText(/Open a Rails repository/)).toBeNull();
  });
});
