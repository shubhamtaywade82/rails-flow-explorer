import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resetClientSession } from "../src/api/client.js";
import { QualityDashboard } from "../src/components/QualityDashboard.js";
import { QUALITY_REPORT } from "./qualityFixture.js";

function mockSourceFetch(): string[] {
  const sourceRequests: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/api/session")) {
        return new Response(JSON.stringify({ token: "quality-test-token" }), { status: 200 });
      }
      if (url.includes("/api/repos/repo-1/source")) {
        sourceRequests.push(url);
        return new Response(
          JSON.stringify({
            file: "app/services/unused_service.rb",
            totalLines: 40,
            startLine: 1,
            endLine: 34,
            lines: [
              { number: 1, content: "# frozen_string_literal: true" },
              { number: 2, content: "module Billing" },
              { number: 3, content: "  class UnusedService" },
              { number: 4, content: "    def call" },
              { number: 5, content: "    end" },
              { number: 6, content: "  end" },
              { number: 7, content: "end" },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 404 });
    })
  );
  return sourceRequests;
}

function renderDashboard(overrides: Partial<Parameters<typeof QualityDashboard>[0]> = {}) {
  const props = {
    repoId: "repo-1",
    repoName: "sentinel-vault",
    report: QUALITY_REPORT,
    loading: false,
    error: null,
    includeUndocumented: false,
    onRefresh: vi.fn(),
    onRetry: vi.fn(),
    onToggleUndocumented: vi.fn(),
    onOpenNode: vi.fn(),
    ...overrides,
  };
  render(<QualityDashboard {...props} />);
  return props;
}

describe("QualityDashboard", () => {
  afterEach(() => {
    cleanup();
    resetClientSession();
    vi.unstubAllGlobals();
  });

  it("shows gate overview, filters findings, opens highlighted source, and links to graph nodes", async () => {
    const sourceRequests = mockSourceFetch();
    const props = renderDashboard();

    expect(screen.getByRole("heading", { name: "Quality analysis" })).toBeInTheDocument();
    expect(screen.getByText("Gate failed · 2 errors")).toBeInTheDocument();
    expect(screen.getByText("sentinel-vault · whole app · routes · rev abc1234")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Findings/ }));
    expect(screen.getByText("dead_code_unreferenced_class")).toBeInTheDocument();
    expect(screen.getByText("max_cyclomatic")).toBeInTheDocument();

    const severityGroup = screen.getByRole("group", { name: "Severity filter" });
    fireEvent.click(within(severityGroup).getByRole("button", { name: /Errors/ }));
    expect(screen.queryByText("max_cyclomatic")).toBeNull();
    expect(screen.getByText("dead_code_unreferenced_class")).toBeInTheDocument();

    const filterInput = screen.getByLabelText("Filter findings");
    fireEvent.change(filterInput, { target: { value: "circular" } });
    expect(screen.getByText("circular_dependency")).toBeInTheDocument();
    expect(screen.queryByText("dead_code_unreferenced_class")).toBeNull();

    const row = screen.getByText("circular_dependency").closest("tr") as HTMLElement;
    fireEvent.click(within(row).getByRole("button", { name: "app/services/unused_service.rb:4" }));
    await waitFor(() => {
      const panel = screen.getByLabelText("Finding source");
      expect(within(panel).getByText("app/services/unused_service.rb:4")).toBeInTheDocument();
    });
    await waitFor(() => {
      const highlighted = document.querySelectorAll(".source-line.is-highlighted-line");
      expect(highlighted.length).toBe(1);
      expect(highlighted[0]?.textContent).toContain("def call");
    });
    expect(sourceRequests.length).toBe(1);
    const sourceParams = new URL(sourceRequests[0]!, "http://localhost").searchParams;
    expect(sourceParams.get("file")).toBe("app/services/unused_service.rb");
    expect(sourceParams.get("startLine")).toBe("1");
    expect(sourceParams.get("endLine")).toBe("34");

    fireEvent.click(within(row).getByRole("button", { name: "View node" }));
    expect(props.onOpenNode).toHaveBeenCalledWith("service:UnusedService");

    fireEvent.click(screen.getByRole("button", { name: "Close source panel" }));
    expect(screen.queryByLabelText("Finding source")).toBeNull();
  });

  it("renders every analyzer tab with its evidence and interactions", () => {
    mockSourceFetch();
    const props = renderDashboard();

    fireEvent.click(screen.getByRole("tab", { name: /Complexity/ }));
    expect(screen.getByText("Threshold violations")).toBeInTheDocument();
    expect(screen.getByText("Complexity hotspots")).toBeInTheDocument();
    expect(screen.getAllByText("UnusedService#call").length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByRole("tab", { name: /Dead code/ }));
    expect(screen.getByText("Dead code items")).toBeInTheDocument();
    expect(screen.getByText(/Static graph heuristic/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Cycles/ }));
    const cyclePath = screen.getByLabelText("Cycle 1 path");
    expect(screen.getByText("Cycle 1")).toBeInTheDocument();
    fireEvent.click(within(cyclePath).getAllByRole("button", { name: "UnusedService" })[0]!);
    expect(props.onOpenNode).toHaveBeenCalledWith("service:UnusedService");

    fireEvent.click(screen.getByRole("tab", { name: /SOLID/ }));
    expect(screen.getByText("Implemented principles:")).toBeInTheDocument();
    expect(screen.getByText(/OCP, LSP, and ISP are not inferred/)).toBeInTheDocument();
    expect(screen.getByText("2 distinct responsibility clusters: persistence, notification")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Patterns/ }));
    expect(screen.getByText("Pattern distribution")).toBeInTheDocument();
    expect(screen.getByText("kind=service")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Include undocumented matches (low confidence)"));
    expect(props.onToggleUndocumented).toHaveBeenCalledWith(true);

    fireEvent.click(screen.getByRole("tab", { name: /Coupling/ }));
    expect(screen.getByText("Most coupled nodes")).toBeInTheDocument();
    const sortButton = screen.getByRole("button", { name: /Afferent \(Ca\)/ });
    expect(sortButton.closest("th")).toHaveAttribute("aria-sort", "descending");
    fireEvent.click(sortButton);
    expect(sortButton.closest("th")).toHaveAttribute("aria-sort", "ascending");

    fireEvent.click(screen.getByRole("tab", { name: /Tests/ }));
    expect(screen.getByText("Test coverage")).toBeInTheDocument();
    expect(screen.getByText(/Graph coverage uses tested_by edges, not line coverage/)).toBeInTheDocument();
    expect(screen.getByText("fewer than one assertion per test method")).toBeInTheDocument();
    expect(screen.getByText("Add focused assertions.")).toBeInTheDocument();
  });

  it("shows loading, retryable error, and empty repository states", () => {
    const { unmount } = render(
      <QualityDashboard
        repoId="repo-1"
        report={null}
        loading
        error={null}
        includeUndocumented={false}
        onRefresh={vi.fn()}
        onRetry={vi.fn()}
        onToggleUndocumented={vi.fn()}
        onOpenNode={vi.fn()}
      />
    );
    expect(screen.getByRole("status")).toHaveTextContent("Analyzing whole application quality");
    unmount();

    const onRefresh = vi.fn();
    const onRetry = vi.fn();
    const rendered = render(
      <QualityDashboard
        repoId="repo-1"
        report={null}
        loading={false}
        error="Analysis failed"
        includeUndocumented={false}
        onRefresh={onRefresh}
        onRetry={onRetry}
        onToggleUndocumented={vi.fn()}
        onOpenNode={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Retry analysis" }));
    expect(onRetry).toHaveBeenCalledOnce();
    expect(onRefresh).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Analysis failed");
    rendered.unmount();

    render(
      <QualityDashboard
        repoId=""
        report={null}
        loading={false}
        error={null}
        includeUndocumented={false}
        onRefresh={vi.fn()}
        onRetry={vi.fn()}
        onToggleUndocumented={vi.fn()}
        onOpenNode={vi.fn()}
      />
    );
    expect(screen.getByText(/Register or select a repository/)).toBeInTheDocument();
  });
});
