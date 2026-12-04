import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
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
  it("loads repository, renders modes, switches to Sequence View, and inspects node source", async () => {
    const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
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
      expect(screen.getAllByText("POST /api/v1/secrets").length).toBeGreaterThan(0);
      expect(screen.getAllByText("Secrets::WriteVersion").length).toBeGreaterThan(0);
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
      expect(screen.getByText("Controller calls service")).toBeInTheDocument();
    });

    vi.unstubAllGlobals();
  });
});
