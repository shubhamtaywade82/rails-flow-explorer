import { useEffect, type CSSProperties } from "react";
import {
  Background,
  Controls,
  Handle,
  MiniMap,
  Panel,
  Position,
  ReactFlow,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import type { GraphEdge, GraphNode, ImpactReport, NodeKind } from "@rails-flow-explorer/graph-core";
import {
  ArrowLeftRight,
  ArrowUpDown,
  Box,
  Clock,
  Code2,
  Cog,
  Cpu,
  Database,
  ExternalLink,
  FileCode,
  FlaskConical,
  Globe,
  Mail,
  Maximize2,
  Puzzle,
  Repeat,
  Shield,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react";
import {
  EDGE_COLORS,
  NODE_KIND_META,
  type LayoutDirection,
  type RailsNodeData,
} from "../layout/dagreLayout.js";

const KIND_ICONS: Record<NodeKind, LucideIcon> = {
  route: Globe,
  middleware: Shield,
  controller: Cpu,
  callback: Repeat,
  service: Cog,
  concern: Puzzle,
  model: Box,
  job: Clock,
  mailer: Mail,
  event: Zap,
  external_api: ExternalLink,
  database_table: Database,
  test: FlaskConical,
  method: Code2,
  file: FileCode,
};

function complexityTag(metadata: Record<string, unknown>): string | null {
  const complexity = metadata.complexity;
  if (!complexity || typeof complexity !== "object") return null;
  const record = complexity as Record<string, unknown>;
  const value = typeof record.maxCyclomatic === "number" ? record.maxCyclomatic : record.cyclomatic;
  return typeof value === "number" ? `CC ${value}` : null;
}

function metadataTags(metadata: Record<string, unknown>): string[] {
  const tags: string[] = [];
  if (typeof metadata.verb === "string") tags.push(metadata.verb);
  if (typeof metadata.table === "string") tags.push(`table: ${metadata.table}`);
  if (typeof metadata.actions === "string" && metadata.actions) tags.push(metadata.actions);
  const complexity = complexityTag(metadata);
  if (complexity) tags.push(complexity);
  if (Array.isArray(metadata.patterns)) {
    for (const pattern of metadata.patterns.slice(0, 2)) {
      if (typeof pattern === "string") tags.push(pattern.replace(/_/g, " "));
    }
  }
  return tags;
}

const PROVIDER_BADGES: Record<string, string> = {
  "rails-ai-context": "rails",
  "codegraph-mcp": "codegraph",
  "tree-sitter": "tree",
};

function providerLabels(node: GraphNode): string[] {
  return [...new Set(node.evidence.map((ev) => PROVIDER_BADGES[ev.provider] ?? ev.provider))];
}

function RailsNodeCard({ data }: NodeProps<Node<RailsNodeData>>) {
  const { node, isHighlighted, isSelected, isDimmed, direction } = data;
  const meta = NODE_KIND_META[node.kind];
  const Icon = KIND_ICONS[node.kind];
  const tags = metadataTags(node.metadata);
  const providers = providerLabels(node);
  const classes = ["rails-node", `kind-${node.kind}`, isSelected ? "is-selected" : "", isHighlighted ? "is-highlighted" : "", isDimmed ? "is-dimmed" : ""].filter(Boolean).join(" ");
  const fileLabel = node.file ? `${node.file}${node.startLine ? `:${node.startLine}` : ""}` : null;

  return (
    <div className={classes} style={{ "--node-accent": meta.color } as CSSProperties}>
      <Handle type="target" position={direction === "TB" ? Position.Top : Position.Left} />
      <div className="rails-node-header">
        <span className="rails-node-kind"><Icon size={11} aria-hidden="true" /><span>{meta.label}</span></span>
      </div>
      <div className="rails-node-label" title={node.label}>{node.label}</div>
      {fileLabel && <div className="rails-node-file" title={fileLabel}>{fileLabel}</div>}
      {tags.length > 0 && <div className="rails-node-meta">{tags.map((tag) => (<span key={tag} className="meta-pill">{tag}</span>))}</div>}
      {providers.length > 0 && <div className="rails-node-evidence">{providers.map((p) => (<span key={p} className="provider-badge">{p}</span>))}</div>}
      <Handle type="source" position={direction === "TB" ? Position.Bottom : Position.Right} />
    </div>
  );
}

const nodeTypes = { railsNode: RailsNodeCard };

function ImpactGroup({ title, items, onJump }: { title: string; items: GraphNode[]; onJump: (n: GraphNode) => void }) {
  return (
    <div>
      <div className="panel-title">{title} ({items.length})</div>
      {items.length > 0 && (
        <div className="impact-chips">
          {items.map((item) => (
            <button key={item.id} type="button" className="chip-btn" onClick={() => onJump(item)}>
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ImpactPanel(props: { impact: ImpactReport; onSelectNode: (n: GraphNode) => void; onClearFocus: () => void }) {
  return (
    <Panel position="top-left">
      <div className="impact-card">
        <div className="panel-card-header">
          <strong>Impact Blast Radius</strong>
          <button type="button" className="btn-ghost btn-icon" aria-label="Clear impact" onClick={props.onClearFocus}>
            <X size={13} />
          </button>
        </div>
        <ImpactGroup title="Direct Callers" items={props.impact.directCallers} onJump={props.onSelectNode} />
        <ImpactGroup title="Transitive Callers" items={props.impact.transitiveCallers} onJump={props.onSelectNode} />
        <ImpactGroup title="Mixin Consumers" items={props.impact.mixinConsumers ?? []} onJump={props.onSelectNode} />
        <ImpactGroup title="Data & Schema Links" items={props.impact.dataDependents ?? []} onJump={props.onSelectNode} />
        <ImpactGroup title="Related Tests" items={props.impact.relatedTests} onJump={props.onSelectNode} />
      </div>
    </Panel>
  );
}

function FitOnNewGraph({ nodeCount }: { nodeCount: number }) {
  const { fitView } = useReactFlow();
  // The `fitView` prop only runs at mount, before the async graph arrives.
  useEffect(() => { if (nodeCount > 0) void fitView({ duration: 220 }); }, [nodeCount, fitView]);
  return null;
}

function CanvasHud(props: { direction: LayoutDirection; onToggleDirection: () => void }) {
  const { fitView } = useReactFlow();
  const Icon = props.direction === "LR" ? ArrowLeftRight : ArrowUpDown;
  return (
    <Panel position="top-right">
      <div className="canvas-hud">
        <button type="button" className="btn-secondary" aria-label="Toggle layout direction" onClick={props.onToggleDirection}>
          <Icon size={13} />
          <span>{props.direction}</span>
        </button>
        <button type="button" className="btn-secondary" aria-label="Fit Graph" onClick={() => void fitView({ duration: 220 })}>
          <Maximize2 size={13} />
          <span>Fit Graph</span>
        </button>
      </div>
    </Panel>
  );
}

function CanvasBottomDock() {
  return (
    <Panel position="bottom-left">
      <div className="canvas-dock">
        <Controls />
        <div className="legend-strip" aria-label="Edge confidence legend">
          <span className="legend-item">
            <span className="legend-swatch" style={{ background: EDGE_COLORS.explicit }} />
            <span>Explicit</span>
          </span>
          <span className="legend-item">
            <span className="legend-swatch" style={{ borderTop: `2px dashed ${EDGE_COLORS.inferred}` }} />
            <span>Inferred</span>
          </span>
          <span className="legend-item">
            <span className="legend-swatch" style={{ background: EDGE_COLORS.observed }} />
            <span>Observed</span>
          </span>
        </div>
      </div>
    </Panel>
  );
}

const STARTER_QUERIES = ["routes", "authentication", "jobs"];

function CanvasOnboarding({ onExploreQuery, noMatches }: { onExploreQuery?: (q: string) => void; noMatches?: boolean }) {
  return (
    <Panel position="top-center">
      <div className="impact-card" style={{ marginTop: 48 }}>
        <strong>Explore a Rails flow</strong>
        <p className="muted-path">
          {noMatches ? "No matches for this query. Try a starter query." : "Open a Rails repository or run a starter query to map routes, services, and models."}
        </p>
        {onExploreQuery && (
          <div className="impact-chips" aria-label="Starter queries">
            {STARTER_QUERIES.map((preset) => (
              <button key={preset} type="button" className="chip-btn" onClick={() => onExploreQuery(preset)}>
                {preset}
              </button>
            ))}
          </div>
        )}
      </div>
    </Panel>
  );
}

function CanvasStatsOverlay({ nodes, edges }: { nodes: Node<RailsNodeData>[]; edges: Edge[] }) {
  const files = new Set(nodes.map((n) => n.data.node.file).filter(Boolean)).size;
  const dataCount = nodes.filter((n) => {
    const k = n.data.node.kind;
    return k === "model" || k === "database_table";
  }).length;
  const items = [
    { label: "Files", value: files },
    { label: "Symbols", value: nodes.length },
    { label: "Data", value: dataCount },
    { label: "Edges", value: edges.length },
  ];
  return (
    <Panel position="top-center">
      <div className="canvas-stats-bar" aria-label="Canvas statistics">
        {items.map((item) => (
          <div key={item.label} className="canvas-stat-pill">
            <span>{item.label}</span>
            <strong>{item.value}</strong>
          </div>
        ))}
      </div>
    </Panel>
  );
}

interface FlowCanvasProps {
  nodes: Node<RailsNodeData>[];
  edges: Edge[];
  theme: "dark" | "light";
  direction: LayoutDirection;
  impact: ImpactReport | null;
  onToggleDirection: () => void;
  onClearFocus: () => void;
  onSelectNode: (node: GraphNode) => void;
  onSelectEdge: (edge: GraphEdge) => void;
  onExploreQuery?: (query: string) => void;
  emptyResult?: boolean;
}

/** Interactive React Flow workbench canvas with kind nodes, layout HUD, and Impact overlay. */
export function FlowCanvas(props: FlowCanvasProps) {
  return (
    <div className="canvas-shell">
      <ReactFlow
        nodes={props.nodes}
        edges={props.edges}
        nodeTypes={nodeTypes}
        colorMode={props.theme}
        fitView
        minZoom={0.05}
        onNodeClick={(_evt, flowNode) => props.onSelectNode(flowNode.data.node)}
        onEdgeClick={(_evt, flowEdge) => {
          const edge = (flowEdge.data as { edge?: GraphEdge } | undefined)?.edge;
          if (edge) props.onSelectEdge(edge);
        }}
      >
        <Background color={props.theme === "dark" ? "#262d3a" : "#cfd6e2"} gap={22} />
        {props.nodes.length > 0 ? (
          <CanvasStatsOverlay nodes={props.nodes} edges={props.edges} />
        ) : (
          <CanvasOnboarding noMatches={props.emptyResult === true} {...(props.onExploreQuery ? { onExploreQuery: props.onExploreQuery } : {})} />
        )}
        {props.impact && <ImpactPanel impact={props.impact} onSelectNode={props.onSelectNode} onClearFocus={props.onClearFocus} />}
        <FitOnNewGraph nodeCount={props.nodes.length} />
        <CanvasHud direction={props.direction} onToggleDirection={props.onToggleDirection} />
        <CanvasBottomDock />
        <MiniMap
          pannable
          zoomable
          nodeColor={(n) => NODE_KIND_META[(n.data as RailsNodeData).node.kind]?.color ?? "#2bb8a6"}
        />
      </ReactFlow>
    </div>
  );
}
