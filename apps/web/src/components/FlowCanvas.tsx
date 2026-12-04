import type { CSSProperties } from "react";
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

function metadataTags(metadata: Record<string, unknown>): string[] {
  const tags: string[] = [];
  if (typeof metadata.verb === "string") tags.push(metadata.verb);
  if (typeof metadata.table === "string") tags.push(`table: ${metadata.table}`);
  if (typeof metadata.actions === "string" && metadata.actions) tags.push(metadata.actions);
  return tags;
}

function RailsNodeCard({ data }: NodeProps<Node<RailsNodeData>>) {
  const { node, isHighlighted, isSelected, isDimmed, direction } = data;
  const meta = NODE_KIND_META[node.kind];
  const Icon = KIND_ICONS[node.kind];
  const tags = metadataTags(node.metadata);
  const classes = ["rails-node", `kind-${node.kind}`, isSelected ? "is-selected" : "", isHighlighted ? "is-highlighted" : "", isDimmed ? "is-dimmed" : ""].filter(Boolean).join(" ");

  return (
    <div className={classes} style={{ "--node-accent": meta.color } as CSSProperties}>
      <Handle type="target" position={direction === "TB" ? Position.Top : Position.Left} />
      <div className="rails-node-header">
        <span className="rails-node-kind"><Icon size={11} aria-hidden="true" /><span>{meta.label}</span></span>
      </div>
      <div className="rails-node-label" title={node.label}>{node.label}</div>
      {node.file && <div className="rails-node-file" title={node.file}>{node.file}</div>}
      {tags.length > 0 && <div className="rails-node-meta">{tags.map((tag) => (<span key={tag} className="meta-pill">{tag}</span>))}</div>}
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
        <ImpactGroup title="Related Tests" items={props.impact.relatedTests} onJump={props.onSelectNode} />
      </div>
    </Panel>
  );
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

function ConfidenceLegend() {
  return (
    <Panel position="bottom-left">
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
        onNodeClick={(_evt, flowNode) => props.onSelectNode(flowNode.data.node)}
        onEdgeClick={(_evt, flowEdge) => {
          const edge = (flowEdge.data as { edge?: GraphEdge } | undefined)?.edge;
          if (edge) props.onSelectEdge(edge);
        }}
      >
        <Background color={props.theme === "dark" ? "#1e293b" : "#cbd5e1"} gap={22} />
        {props.impact && <ImpactPanel impact={props.impact} onSelectNode={props.onSelectNode} onClearFocus={props.onClearFocus} />}
        <CanvasHud direction={props.direction} onToggleDirection={props.onToggleDirection} />
        <ConfidenceLegend />
        <Controls position="bottom-left" style={{ marginBottom: 40 }} />
        <MiniMap
          pannable
          zoomable
          nodeColor={(n) => NODE_KIND_META[(n.data as RailsNodeData).node.kind]?.color ?? "#38bdf8"}
        />
      </ReactFlow>
    </div>
  );
}
