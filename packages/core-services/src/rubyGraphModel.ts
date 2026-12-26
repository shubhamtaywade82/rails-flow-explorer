import { nodeIdentityFromPath } from "@rails-flow-explorer/mcp-adapters";

export interface RubyConstantRef {
  raw: string;
  candidates: string[];
  line?: number;
}

export interface RubyCallRef extends RubyConstantRef {
  method: string;
  line: number;
}

export interface RubyMixinRef extends RubyConstantRef {
  kind: string;
  line: number;
}

export interface RubyMethodDef {
  name: string;
  classMethod: boolean;
  startLine: number;
  endLine: number;
  parameters: number;
  calls: RubyCallRef[];
  selfCalls: Array<{ method: string; line: number }>;
}

export interface RubyDefinition {
  name: string;
  kind: "class" | "module";
  startLine: number;
  endLine: number;
  superclass: RubyConstantRef | null;
  mixins: RubyMixinRef[];
  calls: RubyCallRef[];
  methods: RubyMethodDef[];
}

export interface RubySourceFile {
  path: string;
  requires: Array<{ file: string | null; name: string; line: number }>;
  definitions: RubyDefinition[];
}

export interface RubyTestFile {
  mentions: RubyConstantRef[];
}

export interface RubyGraphScanData {
  files: RubySourceFile[];
  tests: Record<string, RubyTestFile>;
  parseErrors: string[];
}

export interface RubyGraphOptions {
  repository: string;
  revision: string;
  query: string;
}

export const PRISM_PROVIDER = "rfe-prism";
export type DefinitionEntry = { file: string; def: RubyDefinition };

export interface ConstantInfo {
  name: string;
  kind: "class" | "module";
  file: string;
  startLine: number;
  endLine: number;
  defs: DefinitionEntry[];
}

export function constantNodeId(info: ConstantInfo): string {
  return `${info.kind === "module" ? "concern" : "service"}:${info.name}`;
}

export function methodNodeId(info: ConstantInfo, method: RubyMethodDef): string {
  return `method:${info.name}${method.classMethod ? "." : "#"}${method.name}`;
}

function addConstantDefinition(
  byName: Map<string, ConstantInfo>,
  file: string,
  def: RubyDefinition,
): void {
  if (def.name.startsWith("<anonymous")) return;
  const existing = byName.get(def.name);
  if (!existing) {
    byName.set(def.name, {
      name: def.name,
      kind: def.kind,
      file,
      startLine: def.startLine,
      endLine: def.endLine,
      defs: [{ file, def }],
    });
    return;
  }
  existing.defs.push({ file, def });
  if (def.kind === "class") existing.kind = "class";
}

export function collectConstants(files: RubySourceFile[]): Map<string, ConstantInfo> {
  const byName = new Map<string, ConstantInfo>();
  for (const file of files) {
    for (const def of file.definitions) addConstantDefinition(byName, file.path, def);
  }
  return byName;
}

export function primaryDefinition(file: RubySourceFile): RubyDefinition | undefined {
  const expected = nodeIdentityFromPath(file.path).label;
  return file.definitions.find((def) => def.name === expected)
    ?? file.definitions.find((def) => !def.name.startsWith("<anonymous"));
}

export function resolveConstant(ref: RubyConstantRef, constants: Map<string, ConstantInfo>): ConstantInfo | undefined {
  for (const candidate of ref.candidates) {
    const hit = constants.get(candidate);
    if (hit) return hit;
  }
  return undefined;
}

export function resolveBySuffix(ref: RubyConstantRef, constants: Map<string, ConstantInfo>): ConstantInfo | undefined {
  const exact = resolveConstant(ref, constants);
  if (exact) return exact;
  for (const candidate of ref.candidates) {
    const matches = [...constants.values()].filter((info) => info.name.endsWith(`::${candidate}`));
    if (matches.length === 1) return matches[0];
  }
  return undefined;
}

export function findMethodNode(info: ConstantInfo, methodName: string, classMethod: boolean): string | undefined {
  for (const { def } of info.defs) {
    const method = def.methods.find((m) => m.name === methodName && m.classMethod === classMethod)
      ?? def.methods.find((m) => m.name === methodName);
    if (method) return methodNodeId(info, method);
  }
  return undefined;
}
