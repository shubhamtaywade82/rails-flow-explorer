import type { CouplingReport } from "../couplingAnalyzer.js";
import { limitItems } from "./limits.js";
import type { Cycle, CycleReport } from "../cycleDetector.js";
import {
  analyzerMeta, locationFields, nodeEvidence, nodeRaw, type WorkbenchDetail,
} from "./detailModel.js";
import { formatNumber, locationLabel, plural } from "./format.js";

function cycleDetail(cycle: Cycle, index: number, tool: string): WorkbenchDetail {
  const id = `cycle-${index}`;
  const nodesById = new Map(cycle.nodes.map((node) => [node.id, node]));
  const labels = cycle.path.map((nodeId) => nodesById.get(nodeId)?.label ?? nodeId);
  const fileEntries = cycle.nodes
    .map((node) => locationLabel(node.file, node.startLine))
    .filter((value) => value.length > 0);
  return {
    id, category: "cycles", categoryLabel: "Cycles", tool,
    kind: "cycle", title: `Cycle ${index + 1} · ${cycle.size} ${plural(cycle.size, "node")}`,
    subtitle: labels.join(" → "),
    summary: `Circular dependency across ${cycle.size} ${plural(cycle.size, "node")}.`,
    badges: [
      { text: `${cycle.size} ${plural(cycle.size, "node")}`, tone: "error" },
      { text: `${cycle.edges.length} ${plural(cycle.edges.length, "edge")}`, tone: "copper" },
    ],
    metrics: [
      { label: "Cycle size", value: String(cycle.size) },
      { label: "Edges counted", value: String(cycle.edges.length) },
      { label: "Files involved", value: String(fileEntries.length) },
    ],
    evidence: [
      `Path: ${labels.join(" → ")}`,
      ...cycle.nodes.map((node) => `${node.label} (${node.kind}) · ${locationLabel(node.file, node.startLine) || node.id}`),
    ],
    raw: {
      size: cycle.size,
      path: cycle.path,
      edges: cycle.edges,
      nodes: cycle.nodes.map((node) => nodeRaw(node)),
    },
  };
}

const MAX_CYCLE_DETAILS = 200;

export function cycleDetails(report: CycleReport): Record<string, WorkbenchDetail> {
  const details: Record<string, WorkbenchDetail> = {};
  report.cycles.slice(0, limitItems(MAX_CYCLE_DETAILS)).forEach((cycle, index) => {
    details[`cycle-${index}`] = cycleDetail(cycle, index, analyzerMeta("cycles").tool);
  });
  return details;
}

export function couplingDetails(report: CouplingReport): Record<string, WorkbenchDetail> {
  const details: Record<string, WorkbenchDetail> = {};
  report.nodes.forEach(({ node, metrics }, index) => {
    const id = `coupling-${index}`;
    details[id] = {
      id, category: "coupling", categoryLabel: "Coupling", tool: analyzerMeta("coupling").tool,
      kind: "coupling_node", title: node.label,
      subtitle: `${node.kind} · afferent ${metrics.afferent} · efferent ${metrics.efferent}`,
      ...locationFields(node.file, node.startLine),
      summary: `Instability ${formatNumber(metrics.instability, 3)} from ${metrics.afferent} afferent and ${metrics.efferent} efferent graph edges.`,
      badges: [
        { text: node.kind, tone: "copper" },
        { text: metrics.abstract ? "abstract" : "concrete", tone: metrics.abstract ? "cyan" : "neutral" },
        { text: `instability ${formatNumber(metrics.instability, 2)}`, tone: "neutral" },
      ],
      metrics: [
        { label: "Afferent (fan-in)", value: String(metrics.afferent) },
        { label: "Efferent (fan-out)", value: String(metrics.efferent) },
        { label: "Instability", value: formatNumber(metrics.instability, 3) },
        { label: "Abstract", value: metrics.abstract ? "yes" : "no" },
        { label: "Node kind", value: node.kind },
      ],
      evidence: [
        "Computed from static graph edges: instability = efferent / (afferent + efferent).",
        ...nodeEvidence(node),
      ],
      raw: { node: nodeRaw(node), metrics },
    };
  });
  return details;
}
