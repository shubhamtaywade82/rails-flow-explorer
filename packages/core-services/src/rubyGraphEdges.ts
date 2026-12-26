import type { EdgeKind, GraphEdge, GraphNode } from "@rails-flow-explorer/graph-core";
import {
  PRISM_PROVIDER,
  constantNodeId,
  findMethodNode,
  methodNodeId,
  primaryDefinition,
  resolveBySuffix,
  resolveConstant,
  type ConstantInfo,
  type RubyDefinition,
  type RubyGraphScanData,
  type RubyMethodDef,
  type RubySourceFile,
} from "./rubyGraphModel.js";

interface EdgeEvidence {
  file: string;
  line: number;
  description: string;
  confidence?: "explicit" | "inferred";
}

interface EdgeContext {
  constants: Map<string, ConstantInfo>;
  edges: EdgeCollector;
}

class EdgeCollector {
  readonly edges = new Map<string, GraphEdge>();

  add(source: string, target: string, kind: EdgeKind, evidence: EdgeEvidence): void {
    if (source === target) return;
    const id = `${PRISM_PROVIDER}:${source}:${kind}:${target}`;
    if (this.edges.has(id)) return;
    this.edges.set(id, {
      id,
      source,
      target,
      kind,
      confidence: evidence.confidence ?? "explicit",
      evidence: [{
        provider: PRISM_PROVIDER,
        kind: "source_reference",
        file: evidence.file,
        startLine: Math.max(1, evidence.line),
        description: evidence.description,
      }],
    });
  }
}

function addMethodCalls(ctx: EdgeContext, info: ConstantInfo, method: RubyMethodDef, file: string): void {
  const source = methodNodeId(info, method);
  const owner = `${info.name}${method.classMethod ? "." : "#"}${method.name}`;
  for (const call of method.calls) {
    const target = resolveConstant(call, ctx.constants);
    if (!target || target.name === info.name) continue;
    const targetMethod = call.method === "new" ? undefined : findMethodNode(target, call.method, true);
    ctx.edges.add(source, targetMethod ?? constantNodeId(target), "calls", {
      file,
      line: call.line,
      description: `${owner} calls ${call.raw}.${call.method} at line ${call.line}`,
      confidence: "inferred",
    });
  }
  for (const selfCall of method.selfCalls) {
    const target = findMethodNode(info, selfCall.method, method.classMethod);
    if (!target) continue;
    ctx.edges.add(source, target, "calls", {
      file,
      line: selfCall.line,
      description: `${owner} calls ${selfCall.method} at line ${selfCall.line}`,
      confidence: "inferred",
    });
  }
}

function addDefinitionRelations(
  ctx: EdgeContext,
  info: ConstantInfo,
  file: string,
  def: RubyDefinition,
): void {
  const source = constantNodeId(info);
  if (def.superclass) {
    const parent = resolveConstant(def.superclass, ctx.constants);
    const line = def.superclass.line ?? def.startLine;
    if (parent) {
      ctx.edges.add(source, constantNodeId(parent), "inherits", {
        file, line, description: `${info.name} inherits from ${def.superclass.raw} at line ${line}`,
      });
    }
  }
  for (const mixin of def.mixins) {
    const target = resolveConstant(mixin, ctx.constants);
    if (!target) continue;
    ctx.edges.add(source, constantNodeId(target), "includes", {
      file, line: mixin.line, description: `${info.name} ${mixin.kind}s ${mixin.raw} at line ${mixin.line}`,
    });
  }
  for (const call of def.calls) {
    const target = resolveConstant(call, ctx.constants);
    if (!target) continue;
    ctx.edges.add(source, constantNodeId(target), "calls", {
      file, line: call.line, description: `${info.name} calls ${call.raw}.${call.method} at line ${call.line}`,
    });
  }
  for (const method of def.methods) addMethodCalls(ctx, info, method, file);
}

function addConstantRelations(ctx: EdgeContext): void {
  for (const info of ctx.constants.values()) {
    for (const { file, def } of info.defs) addDefinitionRelations(ctx, info, file, def);
  }
}

function addRequireEdges(files: RubySourceFile[], edges: EdgeCollector): void {
  const byPath = new Map(files.map((file) => [file.path, file]));
  for (const file of files) {
    const sourceDef = primaryDefinition(file);
    if (!sourceDef) continue;
    const sourceId = `${sourceDef.kind === "module" ? "concern" : "service"}:${sourceDef.name}`;
    for (const req of file.requires) {
      if (!req.file) continue;
      const targetFile = byPath.get(req.file);
      const targetDef = targetFile ? primaryDefinition(targetFile) : undefined;
      if (!targetDef) continue;
      const targetId = `${targetDef.kind === "module" ? "concern" : "service"}:${targetDef.name}`;
      edges.add(sourceId, targetId, "depends_on", {
        file: file.path, line: req.line, description: `${file.path} requires ${req.name} at line ${req.line}`,
      });
    }
  }
}

function testNodes(
  tests: RubyGraphScanData["tests"],
  constants: Map<string, ConstantInfo>,
  edges: EdgeCollector,
): GraphNode[] {
  const nodes: GraphNode[] = [];
  for (const path of Object.keys(tests).sort()) {
    const id = `test:${path}`;
    nodes.push({
      id,
      kind: "test",
      label: path,
      file: path,
      metadata: { language: "ruby" },
      evidence: [{ provider: PRISM_PROVIDER, kind: "source_reference", file: path, description: `Ruby test file ${path}` }],
    });
    for (const mention of tests[path]!.mentions) {
      const target = resolveBySuffix(mention, constants);
      if (!target) continue;
      const line = mention.line ?? 1;
      edges.add(constantNodeId(target), id, "tested_by", {
        file: path, line, description: `${path} references ${mention.raw} at line ${line}`, confidence: "inferred",
      });
    }
  }
  return nodes;
}

/** Build edges and test nodes for a standalone Ruby graph scan. */
export function collectRubyEdges(
  scan: RubyGraphScanData,
  constants: Map<string, ConstantInfo>,
): { edges: Map<string, GraphEdge>; testNodes: GraphNode[] } {
  const collector = new EdgeCollector();
  const ctx: EdgeContext = { constants, edges: collector };
  addConstantRelations(ctx);
  addRequireEdges(scan.files, collector);
  const nodes = testNodes(scan.tests, constants, collector);
  return { edges: collector.edges, testNodes: nodes };
}
