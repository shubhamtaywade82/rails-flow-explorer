import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resetClientSession } from "../src/api/client.js";
import { App } from "../src/App.js";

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

    const symbolInput = screen.getByLabelText("Filter symbols in graph");
    fireEvent.change(symbolInput, { target: { value: "WriteVersion" } });
    fireEvent.click(screen.getByRole("button", { name: /Jump to Secrets::WriteVersion/ }));
    await waitFor(() => {
      expect(screen.getByText("module Secrets")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Only Service" }));
    expect(
      screen.getAllByText("POST /api/v1/secrets").find((el) => el.classList.contains("rails-node-label"))
    ).toBeUndefined();
    fireEvent.click(screen.getByRole("button", { name: "All" }));
    expect(
      screen.getAllByText("POST /api/v1/secrets").find((el) => el.classList.contains("rails-node-label"))
    ).toBeDefined();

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
    expect(within(navigator).getByText("Entry Points")).toBeInTheDocument();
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
    expect(within(traceConsole).getByText(/MCP Trace/)).toBeInTheDocument();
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
});
