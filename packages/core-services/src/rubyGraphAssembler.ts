import { FeatureGraphSchema, type FeatureGraph, type GraphNode } from "@rails-flow-explorer/graph-core";
import { collectRubyEdges } from "./rubyGraphEdges.js";
import {
  PRISM_PROVIDER,
  collectConstants,
  constantNodeId,
  methodNodeId,
  type ConstantInfo,
  type RubyGraphOptions,
  type RubyGraphScanData,
  type RubyMethodDef,
} from "./rubyGraphModel.js";

export type {
  RubyCallRef,
  RubyConstantRef,
  RubyDefinition,
  RubyGraphOptions,
  RubyGraphScanData,
  RubyMethodDef,
  RubyMixinRef,
  RubySourceFile,
  RubyTestFile,
} from "./rubyGraphModel.js";

function constantNode(info: ConstantInfo): GraphNode {
  return {
    id: constantNodeId(info),
    kind: info.kind === "module" ? "concern" : "service",
    label: info.name,
    file: info.file,
    startLine: info.startLine,
    endLine: info.endLine,
    metadata: { language: "ruby", rubyKind: info.kind },
    evidence: [{
      provider: PRISM_PROVIDER,
      kind: "source_reference",
      file: info.file,
      startLine: info.startLine,
      endLine: info.endLine,
      description: `Ruby ${info.kind} ${info.name} defined in ${info.file}`,
    }],
  };
}

function methodNode(info: ConstantInfo, method: RubyMethodDef, file: string): GraphNode {
  return {
    id: methodNodeId(info, method),
    kind: "method",
    label: method.name,
    file,
    startLine: method.startLine,
    endLine: method.endLine,
    metadata: {
      owner: info.name,
      classMethod: method.classMethod,
      parameters: method.parameters,
    },
    evidence: [{
      provider: PRISM_PROVIDER,
      kind: "source_reference",
      file,
      startLine: method.startLine,
      endLine: method.endLine,
      description: `Method ${info.name}${method.classMethod ? "." : "#"}${method.name}`,
    }],
  };
}

function methodNodes(info: ConstantInfo): GraphNode[] {
  const nodes: GraphNode[] = [];
  const seen = new Set<string>();
  for (const { file, def } of info.defs) {
    for (const method of def.methods) {
      const id = methodNodeId(info, method);
      if (seen.has(id)) continue;
      seen.add(id);
      nodes.push(methodNode(info, method, file));
    }
  }
  return nodes;
}

function constantNodes(constants: Map<string, ConstantInfo>): GraphNode[] {
  const nodes: GraphNode[] = [];
  for (const info of [...constants.values()].sort((a, b) => a.name.localeCompare(b.name))) {
    nodes.push(constantNode(info), ...methodNodes(info));
  }
  return nodes;
}

/** Assemble a deterministic FeatureGraph from a standalone-Ruby Prism scan. */
export function assembleRubyGraph(scan: RubyGraphScanData, options: RubyGraphOptions): FeatureGraph {
  const constants = collectConstants(scan.files);
  const { edges, testNodes } = collectRubyEdges(scan, constants);
  const nodes = [...constantNodes(constants), ...testNodes];
  const graph: FeatureGraph = {
    repository: options.repository,
    revision: options.revision,
    query: options.query,
    generatedAt: new Date().toISOString(),
    providers: [PRISM_PROVIDER],
    nodes,
    edges: [...edges.values()],
    coverage: [{
      provider: PRISM_PROVIDER,
      capability: "ruby_graph",
      status: "available",
      edges: edges.size,
      withdrawnEdges: 0,
    }],
    ...(scan.parseErrors.length > 0
      ? { notes: [`Parsed ${scan.parseErrors.length} Ruby file(s) with syntax errors.`] }
      : {}),
  };
  return FeatureGraphSchema.parse(graph);
}

/** A valid graph carrying an honest unavailable note when the Ruby scanner cannot run. */
export function emptyRubyGraph(options: RubyGraphOptions, reason: string): FeatureGraph {
  return FeatureGraphSchema.parse({
    repository: options.repository,
    revision: options.revision,
    query: options.query,
    generatedAt: new Date().toISOString(),
    providers: [],
    nodes: [],
    edges: [],
    notes: [`Standalone Ruby graph unavailable: ${reason}`],
    coverage: [{
      provider: PRISM_PROVIDER,
      capability: "ruby_graph",
      status: "unavailable",
      edges: 0,
      withdrawnEdges: 0,
      reason: "standalone Ruby graph scan did not complete",
    }],
  });
}
