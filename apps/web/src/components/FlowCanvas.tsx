import {
  Background,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import type { GraphEdge, GraphNode } from "@rails-flow-explorer/graph-core";
import type { RailsNodeData } from "../layout/dagreLayout.js";

function RailsNodeCard({ data }: NodeProps<Node<RailsNodeData>>) {
  const { node, isHighlighted, isSelected } = data;
  const classes = [
    "rails-node",
    `kind-${node.kind}`,
    isSelected ? "is-selected" : "",
    isHighlighted ? "is-highlighted" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={classes}>
      <Handle type="target" position={Position.Left} />
      <div className="rails-node-kind">{node.kind.replace("_", " ")}</div>
      <div className="rails-node-label">{node.label}</div>
      {node.file && <div className="rails-node-file">{node.file}</div>}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

const nodeTypes = { railsNode: RailsNodeCard };

interface FlowCanvasProps {
  nodes: Node<RailsNodeData>[];
  edges: Edge[];
  onSelectNode: (node: GraphNode) => void;
  onSelectEdge: (edge: GraphEdge) => void;
}

export function FlowCanvas({ nodes, edges, onSelectNode, onSelectEdge }: FlowCanvasProps) {
  return (
    <div className="canvas-shell">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        onNodeClick={(_evt, flowNode) => onSelectNode(flowNode.data.node)}
        onEdgeClick={(_evt, flowEdge) => {
          const edge = (flowEdge.data as { edge?: GraphEdge } | undefined)?.edge;
          if (edge) onSelectEdge(edge);
        }}
      >
        <Background color="#334155" gap={20} />
        <Controls />
        <MiniMap pannable zoomable nodeColor="#38bdf8" />
      </ReactFlow>
    </div>
  );
}
