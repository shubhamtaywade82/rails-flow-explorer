import type { NodeKind } from "@rails-flow-explorer/graph-core";

function camelizeSegment(segment: string): string {
  return segment
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
}

const CONCERN_PATH_RE = /^app\/(?:(?:controllers|services|models|jobs|mailers|workers)\/)?concerns\//;
const APP_LAYER_PREFIX_RE = /^app\/(?:(?:controllers|services|models|jobs|mailers|workers)\/(?:concerns\/)?|concerns\/|interactions\/)/;

const LAYER_RULES: ReadonlyArray<{ prefix: RegExp; kind: NodeKind }> = [
  { prefix: CONCERN_PATH_RE, kind: "concern" },
  { prefix: /^app\/controllers\//, kind: "controller" },
  { prefix: /^app\/(?:services|interactions)\//, kind: "service" },
  { prefix: /^app\/(?:jobs|workers)\//, kind: "job" },
  { prefix: /^app\/mailers\//, kind: "mailer" },
  { prefix: /^app\/models\//, kind: "model" },
];

/** Convert a Rails relative file path like app/services/secrets/write_version.rb to a class name. */
export function classNameFromFile(filePath: string): string {
  const stripped = filePath.replace(APP_LAYER_PREFIX_RE, "").replace(/\.rb$/, "");
  return stripped.split("/").map(camelizeSegment).join("::");
}

/** Convert a CamelCase Rails constant like Api::V1::SecretsController to a file path. */
export function fileFromClassName(kind: "model" | "controller", className: string): string {
  const snake = className
    .split("::")
    .map((part) =>
      part
        .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
        .replace(/([a-z\d])([A-Z])/g, "$1_$2")
        .toLowerCase()
    )
    .join("/");
  const folder = kind === "controller" ? "app/controllers" : "app/models";
  return `${folder}/${snake}.rb`;
}

/** Convert a controller route target like api/v1/secrets#create to Api::V1::SecretsController. */
export function controllerNameFromRoute(target: string): string {
  const controllerPath = target.split("#")[0] ?? target;
  const camelized = controllerPath.split("/").map(camelizeSegment).join("::");
  return camelized.endsWith("Controller") ? camelized : `${camelized}Controller`;
}

const LIB_FILE_RE = /^lib\/(.+)\.rb$/;

/** Infer a NodeKind and stable node ID from a Rails or gem file path. */
export function nodeIdentityFromPath(filePath: string): {
  id: string;
  kind: NodeKind;
  label: string;
} {
  for (const rule of LAYER_RULES) {
    if (!rule.prefix.test(filePath)) continue;
    const label = classNameFromFile(filePath);
    return { id: `${rule.kind}:${label}`, kind: rule.kind, label };
  }
  const libMatch = LIB_FILE_RE.exec(filePath);
  if (libMatch) {
    const label = libMatch[1]!.split("/").map(camelizeSegment).join("::");
    return { id: `service:${label}`, kind: "service", label };
  }
  if (filePath.startsWith("spec/") || filePath.startsWith("test/")) {
    return { id: `test:${filePath}`, kind: "test", label: filePath };
  }
  return { id: `file:${filePath}`, kind: "file", label: filePath };
}

/** Split a Markdown report into sections keyed by level-2 headings (`## Heading`). */
export function splitMarkdownSections(markdown: string): Map<string, string> {
  const sections = new Map<string, string>();
  let currentTitle = "";
  const buffer: string[] = [];

  for (const line of markdown.split("\n")) {
    const match = /^##\s+(.+)$/.exec(line.trim());
    if (match) {
      if (currentTitle) sections.set(currentTitle, buffer.join("\n"));
      currentTitle = match[1]!.replace(/\s*\(\d+.*\)$/, "").trim();
      buffer.length = 0;
      continue;
    }
    if (currentTitle) buffer.push(line);
  }
  if (currentTitle) sections.set(currentTitle, buffer.join("\n"));
  return sections;
}
