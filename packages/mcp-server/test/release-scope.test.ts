// rfe-mcp ships its workspace packages inlined in one bundle, so a fix in any of them changes what users install.
// release-please only counts a commit for a package when a changed file is under that package's configured path
// (every file, for "."), minus `exclude-paths`. A config that misses a bundled package releases nothing, silently.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const readJson = <T>(file: string): T => JSON.parse(readFileSync(path.join(ROOT, file), "utf8")) as T;

interface Manifest {
  name: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

interface ReleasePackage {
  "exclude-paths"?: string[];
  "changelog-path"?: string;
  "extra-files"?: { type: string; path: string; jsonpath: string }[];
}

const config = readJson<{ packages: Record<string, ReleasePackage> }>("release-please-config.json");

/** The repository folders whose code is inlined into the published bundle, the server's own folder included. */
function bundledFolders(): string[] {
  const folderByName = new Map(
    readdirSync(path.join(ROOT, "packages")).map((dir) => [readJson<Manifest>(`packages/${dir}/package.json`).name, `packages/${dir}`]),
  );
  const found = new Set<string>(["packages/mcp-server"]);
  for (const folder of found) {
    const manifest = readJson<Manifest>(`${folder}/package.json`);
    const deps = Object.entries({ ...manifest.dependencies, ...manifest.devDependencies });
    for (const [name, range] of deps) {
      const local = range.startsWith("workspace:") ? folderByName.get(name) : undefined;
      if (local) found.add(local);
    }
  }
  return [...found].sort();
}

const under = (file: string, folder: string): boolean => folder === "." || file.startsWith(`${folder}/`);

function startsARelease(file: string): boolean {
  return Object.entries(config.packages).some(
    ([folder, pkg]) => under(file, folder) && !(pkg["exclude-paths"] ?? []).some((excluded) => under(file, excluded)),
  );
}

describe("release scope", () => {
  it("finds every workspace package that the bundle inlines", () => {
    expect(bundledFolders()).toEqual(["packages/core-services", "packages/graph-core", "packages/mcp-adapters", "packages/mcp-server"]);
  });

  it.each(bundledFolders())("releases rfe-mcp for a change in %s", (folder) => {
    expect(startsARelease(`${folder}/src/index.ts`)).toBe(true);
  });

  it.each(["apps/web/src/App.tsx", "apps/server/src/index.ts", "docs/CI.md", "spikes/s0/notes.md", ".github/workflows/ci.yml", "scripts/install-mcp.sh"])(
    "does not release rfe-mcp for %s, which is not in the bundle",
    (file) => {
      expect(startsARelease(file)).toBe(false);
    },
  );

  it("writes the new version and changelog into the published package", () => {
    const [release] = Object.values(config.packages);
    expect(release?.["changelog-path"]).toBe("packages/mcp-server/CHANGELOG.md");
    expect(release?.["extra-files"]).toContainEqual({ type: "json", path: "packages/mcp-server/package.json", jsonpath: "$.version" });
  });
});
