import { describe, expect, it } from "vitest";
import type { QualityOverviewReport } from "../src/qualityOverview.js";
import { DEFAULT_CONFIG } from "../src/configLoader.js";
import { renderQualityWorkbenchHtml, type QualityWorkbenchMetadata } from "../src/qualityWorkbench/index.js";
import { QUALITY_REPORT } from "../../../apps/web/test/qualityFixture.js";

const METADATA: QualityWorkbenchMetadata = {
  repository: "shop",
  config: DEFAULT_CONFIG,
  toolVersion: "9.9.9",
};

function report(): QualityOverviewReport {
  return structuredClone(QUALITY_REPORT) as QualityOverviewReport;
}

function embeddedDetails(html: string): Record<string, unknown> {
  const match = html.match(/<script id="rfe-workbench-details" type="application\/json">([\s\S]*?)<\/script>/);
  expect(match).not.toBeNull();
  return JSON.parse(match![1]!) as Record<string, unknown>;
}

function embeddedSarif(html: string): { version: string; runs: Array<{ results: unknown[] }> } {
  const match = html.match(/<script id="rfe-workbench-sarif" type="application\/json">([\s\S]*?)<\/script>/);
  expect(match).not.toBeNull();
  return JSON.parse(match![1]!) as { version: string; runs: Array<{ results: unknown[] }> };
}

describe("renderQualityWorkbenchHtml", () => {
  it("renders a self-contained workbench with every view and real report values", () => {
    const html = renderQualityWorkbenchHtml(report(), METADATA);
    expect(html.startsWith("<!doctype html>")).toBe(true);
    for (const view of ["gate", "complexity", "solid", "dead_code", "coupling", "patterns", "tests", "cycles", "sarif", "rubycritic"]) {
      expect(html).toContain(`data-view="${view}"`);
    }
    expect(html).toContain("shop");
    expect(html).toContain("abc1234");
    expect(html).toContain("9.9.9");
    expect(html).toContain("UnusedService#call has cyclomatic complexity 12");
    expect(html).toContain("2.1.0");
    expect(html).not.toContain("<script src");
    expect(html).not.toContain("<link rel=");
    expect(html).not.toContain("@import");
  });

  it("embeds the complete detail records and SARIF log", () => {
    const html = renderQualityWorkbenchHtml(report(), METADATA);
    const details = embeddedDetails(html);
    const sarif = embeddedSarif(html);
    expect(sarif.version).toBe("2.1.0");
    expect(sarif.runs[0]!.results).toHaveLength(3);
    expect(Object.keys(details)).toEqual(expect.arrayContaining([
      "gate-0", "complexity-0", "hotspot-0", "solid-0", "dead-0", "coupling-0", "pattern-0", "test-0", "smell-0", "cycle-0",
    ]));
  });

  it("escapes hostile repository, revision, and finding text in markup and embedded JSON", () => {
    const hostile = report();
    hostile.gate.violations[0]!.message = "bad <script>alert('x')</script>";
    hostile.gate.violations[0]!.file = "app/<img src=x onerror=alert(1)>.rb";
    hostile.deadCode.items[0]!.node.label = "<svg onload=alert(1)>";
    const html = renderQualityWorkbenchHtml(hostile, {
      ...METADATA,
      repository: "<script>steal()</script>",
      config: { ...DEFAULT_CONFIG, forbiddenPatterns: ["<b>"] },
    });
    expect(html).not.toContain("<script>steal()</script>");
    expect(html).not.toContain("<script>alert('x')</script>");
    expect(html).not.toContain("<svg onload=alert(1)>");
    expect(html).not.toContain("<img src=x onerror=alert(1)>");
    expect(html).toContain("&lt;script&gt;steal()&lt;/script&gt;");
    expect(html).toContain("&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt;");
    const jsonScript = html.match(/<script id="rfe-workbench-data" type="application\/json">([\s\S]*?)<\/script>/)![1]!;
    expect(jsonScript).not.toContain("<");
    expect(jsonScript).toContain("\\u003cscript\\u003esteal()");
  });

  it("labels static-analysis limits honestly", () => {
    const html = renderQualityWorkbenchHtml(report(), METADATA);
    expect(html).toContain("not executable line");
    expect(html).toContain("not implemented");
    expect(html).toContain("Source excerpts are not embedded");
    expect(html).toContain("Low-confidence single-signal pattern matches were omitted");
    expect(renderQualityWorkbenchHtml(report(), { ...METADATA, includeUndocumentedPatterns: true }))
      .toContain("were included for this run");
  });

  it("uses the configured thresholds captured in metadata", () => {
    const html = renderQualityWorkbenchHtml(report(), {
      ...METADATA,
      config: { ...DEFAULT_CONFIG, maxMethodLines: 17, maxCouplingAfferent: 3, excludedPaths: ["vendor/"] },
    });
    expect(html).toContain("method_lines &gt; 17");
    expect(html).toContain("afferent ceiling 3");
    expect(html).toContain("1 excluded path pattern");
  });
});
