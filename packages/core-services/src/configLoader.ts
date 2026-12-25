import { readFile } from "node:fs/promises";
import path from "node:path";

export interface RfeQualityConfig {
  maxMethodLines: number;
  maxClassLines: number;
  maxCyclomatic: number;
  maxParameters: number;
  maxNesting: number;
  maxCouplingAfferent: number;
  forbiddenPatterns: string[];
  excludedPaths: string[];
  failOnError: boolean;
}

export const DEFAULT_CONFIG: RfeQualityConfig = {
  maxMethodLines: 30,
  maxClassLines: 300,
  maxCyclomatic: 10,
  maxParameters: 4,
  maxNesting: 3,
  maxCouplingAfferent: 15,
  forbiddenPatterns: [],
  excludedPaths: ["vendor/", "node_modules/", "tmp/", "log/"],
  failOnError: true,
};

const CONFIG_FILENAMES = [".rfe.yml", ".rfe.yaml", ".rfe.json", "rfe.yml", "rfe.yaml", "rfe.json"];

function parseSimpleYaml(raw: string): Record<string, unknown> | null {
  const result: Record<string, unknown> = {};
  let currentSection: string | null = null;
  const sectionData: Record<string, Record<string, unknown>> = {};

  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    if (trimmed.endsWith(":") && !trimmed.includes(" ")) {
      currentSection = trimmed.slice(0, -1);
      sectionData[currentSection] = {};
      continue;
    }

    const match = trimmed.match(/^(\w[\w_]*):\s*(.+)$/);
    if (match) {
      const key = match[1]!;
      const value = match[2]!;
      const parsed = value === "true" ? true : value === "false" ? false : isNaN(Number(value)) ? value.replace(/^["']|["']$/g, "") : Number(value);
      if (currentSection && sectionData[currentSection] !== undefined) {
        sectionData[currentSection]![key] = parsed;
      } else {
        result[key] = parsed;
      }
    }
  }

  if (sectionData.quality) {
    Object.assign(result, sectionData.quality);
  }
  for (const [k, v] of Object.entries(sectionData)) {
    if (k !== "quality") result[k] = v;
  }
  return Object.keys(result).length > 0 ? result : null;
}

export async function loadConfig(repoRoot: string): Promise<RfeQualityConfig> {
  for (const filename of CONFIG_FILENAMES) {
    const configPath = path.join(repoRoot, filename);
    try {
      const raw = await readFile(configPath, "utf8");
      let parsed: Record<string, unknown> | null = null;

      if (filename.endsWith(".json")) {
        parsed = JSON.parse(raw) as Record<string, unknown>;
      } else {
        parsed = parseSimpleYaml(raw);
      }

      if (!parsed || typeof parsed !== "object") continue;
      const quality = (parsed.quality ?? parsed) as Record<string, unknown>;
      return {
        maxMethodLines: (quality.max_method_lines as number) ?? (quality.maxMethodLines as number) ?? DEFAULT_CONFIG.maxMethodLines,
        maxClassLines: (quality.max_class_lines as number) ?? (quality.maxClassLines as number) ?? DEFAULT_CONFIG.maxClassLines,
        maxCyclomatic: (quality.max_cyclomatic as number) ?? (quality.maxCyclomatic as number) ?? DEFAULT_CONFIG.maxCyclomatic,
        maxParameters: (quality.max_parameters as number) ?? (quality.maxParameters as number) ?? DEFAULT_CONFIG.maxParameters,
        maxNesting: (quality.max_nesting as number) ?? (quality.maxNesting as number) ?? DEFAULT_CONFIG.maxNesting,
        maxCouplingAfferent: (quality.max_coupling_afferent as number) ?? (quality.maxCouplingAfferent as number) ?? DEFAULT_CONFIG.maxCouplingAfferent,
        forbiddenPatterns: (quality.forbidden_patterns as string[]) ?? (quality.forbiddenPatterns as string[]) ?? DEFAULT_CONFIG.forbiddenPatterns,
        excludedPaths: (quality.excluded_paths as string[]) ?? (quality.excludedPaths as string[]) ?? DEFAULT_CONFIG.excludedPaths,
        failOnError: (quality.fail_on_error as boolean) ?? (quality.failOnError as boolean) ?? DEFAULT_CONFIG.failOnError,
      };
    } catch {
      // File not found or parse error, try next
    }
  }
  return { ...DEFAULT_CONFIG };
}
