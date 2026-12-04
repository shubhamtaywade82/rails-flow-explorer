import type { NodeKind } from "@rails-flow-explorer/graph-core";

function camelizeSegment(segment: string): string {
  return segment
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
}

/** Convert a Rails relative file path like app/services/secrets/write_version.rb to a class name. */
export function classNameFromFile(filePath: string): string {
  const stripped = filePath
    .replace(/^app\/(controllers|services|models|jobs|mailers|workers|concerns)\//, "")
    .replace(/\.rb$/, "");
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

/** Infer a NodeKind and stable node ID from a Rails file path. */
export function nodeIdentityFromPath(filePath: string): {
  id: string;
  kind: NodeKind;
  label: string;
} {
  if (filePath.startsWith("app/controllers/")) {
    const label = classNameFromFile(filePath);
    return { id: `controller:${label}`, kind: "controller", label };
  }
  if (filePath.startsWith("app/services/") || filePath.startsWith("app/interactions/")) {
    const label = classNameFromFile(filePath);
    return { id: `service:${label}`, kind: "service", label };
  }
  if (filePath.startsWith("app/jobs/") || filePath.startsWith("app/workers/")) {
    const label = classNameFromFile(filePath);
    return { id: `job:${label}`, kind: "job", label };
  }
  if (filePath.startsWith("app/models/")) {
    const label = classNameFromFile(filePath);
    return { id: `model:${label}`, kind: "model", label };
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
