import { scanComplexity, type MethodComplexity } from "./complexityAnalyzer.js";

export interface ComplexityThresholds {
  maxMethodLines: number;
  maxClassLines: number;
  maxCyclomatic: number;
  maxParameters: number;
  maxNesting: number;
}

export const DEFAULT_COMPLEXITY_THRESHOLDS: ComplexityThresholds = {
  maxMethodLines: 30,
  maxClassLines: 300,
  maxCyclomatic: 10,
  maxParameters: 4,
  maxNesting: 3,
};

export type ComplexitySortBy = "cyclomatic" | "lines" | "parameters" | "nesting";

export interface ComplexityViolation {
  file: string;
  line?: number;
  className: string;
  methodName: string;
  metric: string;
  value: number;
  threshold: number;
  message: string;
}

function metricValue(metric: ComplexitySortBy, metrics: MethodComplexity): number {
  if (metric === "lines") return metrics.lines;
  if (metric === "parameters") return metrics.parameters;
  if (metric === "nesting") return metrics.nesting;
  return metrics.cyclomatic;
}

function sortHotspots(hotspots: ComplexityReport["hotspots"], sortBy: ComplexitySortBy): void {
  hotspots.sort((a, b) =>
    metricValue(sortBy, b.metrics) - metricValue(sortBy, a.metrics)
    || b.metrics.cyclomatic - a.metrics.cyclomatic
    || b.metrics.lines - a.metrics.lines);
}

export interface ComplexityReport {
  status: "ok" | "failed" | "unavailable";
  reason?: string;
  filesScanned: number;
  totalMethods: number;
  totalViolations: number;
  violations: ComplexityViolation[];
  hotspots: Array<{
    file: string;
    className: string;
    methodName: string;
    metrics: MethodComplexity;
  }>;
  summary: {
    avgCyclomatic: number;
    avgLines: number;
    maxCyclomatic: number;
    maxLines: number;
  };
}

export async function analyzeComplexity(
  repoPath: string,
  thresholds?: Partial<ComplexityThresholds>,
  sortBy: ComplexitySortBy = "cyclomatic",
): Promise<ComplexityReport> {
  const scan = await scanComplexity(repoPath);

  if (scan.status !== "ok") {
    return {
      status: scan.status,
      ...(scan.reason ? { reason: scan.reason } : {}),
      filesScanned: 0,
      totalMethods: 0,
      totalViolations: 0,
      violations: [],
      hotspots: [],
      summary: { avgCyclomatic: 0, avgLines: 0, maxCyclomatic: 0, maxLines: 0 },
    };
  }

  const t = { ...DEFAULT_COMPLEXITY_THRESHOLDS, ...thresholds };
  const violations: ComplexityViolation[] = [];
  const hotspots: ComplexityReport["hotspots"] = [];
  let totalMethods = 0;
  let totalCyclomatic = 0;
  let totalLines = 0;
  let maxCyclomatic = 0;
  let maxLines = 0;

  for (const [file, fileData] of Object.entries(scan.files)) {
    for (const [className, classData] of Object.entries(fileData.classes)) {
      // Class-level check
      if (classData.lines > t.maxClassLines) {
        violations.push({
          file,
          ...(classData.startLine !== undefined ? { line: classData.startLine } : {}),
          className,
          methodName: "<class>",
          metric: "class_lines",
          value: classData.lines,
          threshold: t.maxClassLines,
          message: `Class ${className} has ${classData.lines} lines (threshold: ${t.maxClassLines})`,
        });
      }

      for (const [methodName, metrics] of Object.entries(classData.methods)) {
        totalMethods++;
        totalCyclomatic += metrics.cyclomatic;
        totalLines += metrics.lines;
        maxCyclomatic = Math.max(maxCyclomatic, metrics.cyclomatic);
        maxLines = Math.max(maxLines, metrics.lines);

        const methodViolations: string[] = [];
        const line = metrics.startLine;
        if (metrics.lines > t.maxMethodLines) {
          methodViolations.push("method_lines");
          violations.push({
            file, ...(line !== undefined ? { line } : {}), className, methodName, metric: "method_lines",
            value: metrics.lines, threshold: t.maxMethodLines,
            message: `${className}#${methodName} has ${metrics.lines} lines (threshold: ${t.maxMethodLines})`,
          });
        }
        if (metrics.cyclomatic > t.maxCyclomatic) {
          methodViolations.push("cyclomatic");
          violations.push({
            file, ...(line !== undefined ? { line } : {}), className, methodName, metric: "cyclomatic",
            value: metrics.cyclomatic, threshold: t.maxCyclomatic,
            message: `${className}#${methodName} has cyclomatic complexity ${metrics.cyclomatic} (threshold: ${t.maxCyclomatic})`,
          });
        }
        if (metrics.parameters > t.maxParameters) {
          methodViolations.push("parameters");
          violations.push({
            file, ...(line !== undefined ? { line } : {}), className, methodName, metric: "parameters",
            value: metrics.parameters, threshold: t.maxParameters,
            message: `${className}#${methodName} has ${metrics.parameters} parameters (threshold: ${t.maxParameters})`,
          });
        }
        if (metrics.nesting > t.maxNesting) {
          methodViolations.push("nesting");
          violations.push({
            file, ...(line !== undefined ? { line } : {}), className, methodName, metric: "nesting",
            value: metrics.nesting, threshold: t.maxNesting,
            message: `${className}#${methodName} has nesting depth ${metrics.nesting} (threshold: ${t.maxNesting})`,
          });
        }

        if (methodViolations.length > 0) {
          hotspots.push({ file, className, methodName, metrics });
        }
      }
    }
  }

  // Sort hotspots by the requested metric descending
  sortHotspots(hotspots, sortBy);

  return {
    status: "ok",
    filesScanned: Object.keys(scan.files).length,
    totalMethods,
    totalViolations: violations.length,
    violations,
    hotspots: hotspots.slice(0, 50),
    summary: {
      avgCyclomatic: totalMethods > 0 ? Math.round((totalCyclomatic / totalMethods) * 100) / 100 : 0,
      avgLines: totalMethods > 0 ? Math.round((totalLines / totalMethods) * 100) / 100 : 0,
      maxCyclomatic,
      maxLines,
    },
  };
}