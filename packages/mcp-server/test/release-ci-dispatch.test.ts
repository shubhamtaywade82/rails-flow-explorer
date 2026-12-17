// release-please opens and updates the release PR with GITHUB_TOKEN, so CI never
// reports on it by itself (the pull_request run waits for approval and the pushes
// start no workflow). release-please.yml must dispatch CI on the release branch,
// and ci.yml must accept that dispatch. A later edit that drops either fails here.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const WORKFLOWS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../.github/workflows");
const read = (name: string): string => readFileSync(path.join(WORKFLOWS, name), "utf8");

function stepText(yaml: string, name: string): string {
  const lines = yaml.split("\n");
  const start = lines.findIndex((line) => line.trim() === `- name: ${name}`);
  if (start < 0) throw new Error(`no step named ${name}`);
  const indent = lines[start]?.match(/^\s*/)?.[0].length ?? 0;
  const end = lines.findIndex(
    (line, i) => i > start && line.trim() !== "" && (line.match(/^\s*/)?.[0].length ?? 0) <= indent,
  );
  return lines.slice(start, end < 0 ? undefined : end).join("\n");
}

describe("release PR gets CI", () => {
  const release = read("release-please.yml");

  it("dispatches ci.yml on the open release PR branch", () => {
    const step = stepText(release, "Run CI on the open release PR");
    expect(step).toMatch(/gh workflow run ci\.yml --ref "\$branch"/);
    expect(step).toMatch(/autorelease: pending/);
  });

  it("grants the release-please job actions: write to dispatch", () => {
    expect(release).toMatch(/actions: write/);
  });

  it("lets ci.yml be dispatched", () => {
    expect(read("ci.yml")).toMatch(/^\s{2}workflow_dispatch:/m);
  });
});
