import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SequenceStep } from "@rails-flow-explorer/graph-core";
import { SequencePanel } from "../src/components/SequencePanel.js";

function step(order: number): SequenceStep {
  return {
    order,
    edgeId: `edge-${order}`,
    fromNodeId: "route:POST:/api/v1/secrets",
    fromLabel: "POST /api/v1/secrets",
    toNodeId: "service:Secrets::WriteVersion",
    toLabel: "Secrets::WriteVersion",
    edgeKind: "calls",
    confidence: "explicit",
    description: "calls WriteVersion.call",
  };
}

describe("SequencePanel step cursor", () => {
  afterEach(() => cleanup());

  it("advances on Next and focuses the target node", () => {
    const onFocusNode = vi.fn();
    render(<SequencePanel steps={[step(1)]} onFocusNode={onFocusNode} />);

    expect(screen.getByText("1 steps")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next step" }));

    expect(screen.getByText("Step 1 of 1")).toBeInTheDocument();
    expect(onFocusNode).toHaveBeenCalledWith("service:Secrets::WriteVersion");
  });

  it("resets the cursor when a new steps array replaces the previous one", () => {
    const onFocusNode = vi.fn();
    const { rerender } = render(<SequencePanel steps={[step(1)]} onFocusNode={onFocusNode} />);
    fireEvent.click(screen.getByRole("button", { name: "Next step" }));
    expect(screen.getByText("Step 1 of 1")).toBeInTheDocument();

    rerender(<SequencePanel steps={[step(1)]} onFocusNode={onFocusNode} />);

    expect(screen.getByText("1 steps")).toBeInTheDocument();
    expect(screen.queryByText("Step 1 of 1")).toBeNull();
  });

  it("keeps the cursor when re-rendered with the same steps array", () => {
    const steps = [step(1), step(2)];
    const onFocusNode = vi.fn();
    const { rerender } = render(<SequencePanel steps={steps} onFocusNode={onFocusNode} />);
    fireEvent.click(screen.getByRole("button", { name: "Next step" }));

    rerender(<SequencePanel steps={steps} onFocusNode={onFocusNode} />);

    expect(screen.getByText("Step 1 of 2")).toBeInTheDocument();
  });
});
