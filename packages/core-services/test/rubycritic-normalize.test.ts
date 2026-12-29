import { describe, expect, it } from "vitest";
import {
  RUBYCRITIC_OUTPUT_MALFORMED,
  inferRubyCriticAnalyzer,
  normalizeRubyCriticReport,
  parseRubyCriticJson,
  rubyCriticRuleId,
  type RubyCriticAnalysisOk,
  type RubyCriticSmell,
} from "../src/rubyCritic/index.js";

const REPO_ROOT = "/repo/shop";

function duplicateCode(locations = [
  { path: `${REPO_ROOT}/app/models/copy.rb`, line: 2 },
  { path: `${REPO_ROOT}/app/models/order.rb`, line: 2 },
]) {
  return {
    context: "Identical code",
    cost: 6,
    locations,
    message: "found in 2 nodes",
    score: 164,
    status: "new",
    type: "DuplicateCode",
  };
}

function longParameterList(line = 2) {
  return {
    context: "Copy#total",
    cost: 0,
    locations: [{ path: `${REPO_ROOT}/app/models/copy.rb`, line }],
    message: "has 5 parameters",
    score: null,
    status: "new",
    type: "LongParameterList",
  };
}

function rawReport() {
  return {
    metadata: { rubycritic: { version: "5.0.0" } },
    score: 58.82,
    analysed_modules: [
      {
        name: "Copy",
        path: `${REPO_ROOT}/app/models/copy.rb`,
        smells: [
          duplicateCode(),
          duplicateCode(),
          longParameterList(),
          longParameterList(),
          {
            context: "Copy#total",
            cost: 0,
            locations: [{ path: `${REPO_ROOT}/app/models/copy.rb`, line: 2 }],
            message: "has a flog score of 42",
            score: 42,
            status: "new",
            type: "HighComplexity",
          },
        ],
        churn: 4,
        committed_at: "2026-12-29 08:33:29 +0530",
        complexity: 41.2,
        duplication: 60,
        methods_count: 2,
        cost: 4.6,
        rating: "C",
      },
      {
        name: "Order",
        path: `${REPO_ROOT}/app/models/order.rb`,
        smells: [
          duplicateCode([
            { path: `${REPO_ROOT}/app/models/order.rb`, line: 2 },
            { path: `${REPO_ROOT}/app/models/copy.rb`, line: 2 },
          ]),
          {
            context: "Order#total",
            cost: 0,
            locations: [{ path: `${REPO_ROOT}/app/models/order.rb`, line: 5 }],
            message: "performs a nil-check",
            score: null,
            status: "new",
            type: "NilCheck",
          },
        ],
        churn: 8,
        committed_at: "2026-12-29 08:30:00 +0530",
        complexity: 22,
        duplication: 60,
        methods_count: 3,
        cost: 2.1,
        rating: "B",
      },
      {
        name: "Legacy",
        path: `${REPO_ROOT}/vendor/bundle/legacy.rb`,
        smells: [
          {
            context: "Legacy#run",
            cost: 0,
            locations: [{ path: `${REPO_ROOT}/vendor/bundle/legacy.rb`, line: 1 }],
            message: "does not depend on instance state",
            score: null,
            status: "new",
            type: "UtilityFunction",
          },
        ],
        churn: 1,
        committed_at: null,
        complexity: 5,
        duplication: 0,
        methods_count: 1,
        cost: 0.2,
        rating: "A",
      },
    ],
  };
}

function okAnalysis(raw: unknown, excludedPaths: string[] = ["vendor/"]): RubyCriticAnalysisOk {
  const analysis = normalizeRubyCriticReport(raw, {
    repoRoot: REPO_ROOT,
    analyzedRevision: "abc1234",
    excludedPaths,
    generatedAt: "2026-12-29T00:00:00.000Z",
  });
  expect(analysis.status, analysis.status === "ok" ? "" : analysis.reason).toBe("ok");
  return analysis as RubyCriticAnalysisOk;
}

function smellByType(analysis: RubyCriticAnalysisOk, type: string): RubyCriticSmell {
  const smell = analysis.smells.find((candidate) => candidate.type === type);
  if (!smell) throw new Error(`missing smell ${type}`);
  return smell;
}

describe("normalizeRubyCriticReport", () => {
  it("normalizes RubyCritic 5.0.0 metrics, scores, ratings and repository-relative paths", () => {
    const analysis = okAnalysis(rawReport());
    expect(analysis.version).toBe("5.0.0");
    expect(analysis.analyzedRevision).toBe("abc1234");
    expect(analysis.generatedAt).toBe("2026-12-29T00:00:00.000Z");
    expect(analysis.score).toBe(58.82);
    expect(analysis.rating).toBe("C");
    expect(analysis.files.map((file) => file.path)).toEqual([
      "app/models/copy.rb",
      "app/models/order.rb",
    ]);
    expect(analysis.files[0]).toEqual({
      name: "Copy",
      path: "app/models/copy.rb",
      rating: "C",
      complexity: 41.2,
      duplication: 60,
      churn: 4,
      methodsCount: 2,
      cost: 4.6,
      committedAt: "2026-12-29 08:33:29 +0530",
    });
  });

  it("infers Reek, Flay and Flog analysers and gives each finding a distinct rule", () => {
    const analysis = okAnalysis(rawReport());
    expect(inferRubyCriticAnalyzer("DuplicateCode")).toBe("flay");
    expect(inferRubyCriticAnalyzer("HighComplexity")).toBe("flog");
    expect(inferRubyCriticAnalyzer("VeryHighComplexity")).toBe("flog");
    expect(inferRubyCriticAnalyzer("LongParameterList")).toBe("reek");
    expect(rubyCriticRuleId("HighComplexity")).toBe("rubycritic_flog_high_complexity");

    expect(smellByType(analysis, "DuplicateCode")).toMatchObject({
      analyzer: "flay",
      rule: "rubycritic_flay_duplicate_code",
    });
    expect(smellByType(analysis, "LongParameterList")).toMatchObject({
      analyzer: "reek",
      rule: "rubycritic_reek_long_parameter_list",
    });
    expect(smellByType(analysis, "HighComplexity")).toMatchObject({
      analyzer: "flog",
      rule: "rubycritic_flog_high_complexity",
    });
  });

  it("deduplicates repeated findings and multi-file duplicates with stable sorted locations", () => {
    const analysis = okAnalysis(rawReport());
    expect(analysis.smells).toHaveLength(4);
    expect(analysis.smells.filter((smell) => smell.type === "DuplicateCode")).toHaveLength(1);
    expect(analysis.smells.filter((smell) => smell.type === "LongParameterList")).toHaveLength(1);

    const duplicate = smellByType(analysis, "DuplicateCode");
    expect(duplicate).toMatchObject({
      context: "Identical code",
      message: "found in 2 nodes",
      file: "app/models/copy.rb",
      line: 2,
      relatedFiles: ["app/models/order.rb"],
      cost: 6,
      score: 164,
      status: "new",
      locations: [
        { file: "app/models/copy.rb", line: 2 },
        { file: "app/models/order.rb", line: 2 },
      ],
    });
    expect(duplicate.fingerprint).toMatch(/^[0-9a-f]{16}$/);
  });

  it("reports summary counts, rating distribution inputs and averages", () => {
    const analysis = okAnalysis(rawReport());
    expect(analysis.summary).toEqual({
      filesAnalyzed: 2,
      totalSmells: 4,
      rating: "C",
      averageComplexity: 31.6,
      maxComplexity: 41.2,
      averageDuplication: 60,
      maxDuplication: 60,
      averageChurn: 6,
      maxChurn: 8,
      smellsByAnalyzer: { reek: 2, flay: 1, flog: 1 },
      smellsByType: {
        DuplicateCode: 1,
        HighComplexity: 1,
        LongParameterList: 1,
        NilCheck: 1,
      },
    });
  });

  it("keeps fingerprints stable when source lines move", () => {
    const first = smellByType(okAnalysis(rawReport()), "LongParameterList");
    const moved = rawReport();
    moved.analysed_modules[0]!.smells[2]!.locations[0]!.line = 14;
    moved.analysed_modules[0]!.smells[3]!.locations[0]!.line = 14;
    const second = smellByType(okAnalysis(moved), "LongParameterList");
    expect(second.line).toBe(14);
    expect(second.fingerprint).toBe(first.fingerprint);
  });

  it("filters excluded files and locations, drops escaped paths, and normalizes relative paths", () => {
    const raw = {
      metadata: { rubycritic: { version: "5.0.0" } },
      score: 70,
      analysed_modules: [
        {
          name: "Order",
          path: `${REPO_ROOT}/app/models/order.rb`,
          smells: [
            {
              type: "NilCheck",
              context: "Order#total",
              message: "performs a nil-check",
              cost: 0,
              locations: [
                { path: `${REPO_ROOT}/app/models/order.rb`, line: 3 },
                { path: `${REPO_ROOT}/vendor/plugin.rb`, line: 1 },
              ],
              score: null,
              status: "new",
            },
            {
              type: "UtilityFunction",
              context: "Order#helper",
              message: "only vendor location",
              cost: 0,
              locations: [{ path: `${REPO_ROOT}/vendor/plugin.rb`, line: 2 }],
              score: null,
              status: "new",
            },
          ],
          churn: 1,
          committed_at: null,
          complexity: 3,
          duplication: 0,
          methods_count: 1,
          cost: 1,
          rating: "A",
        },
        {
          name: "PaymentService",
          path: "./app/services/payment_service.rb",
          smells: [],
          churn: 2,
          committed_at: null,
          complexity: 4,
          duplication: 0,
          methods_count: 2,
          cost: 1.5,
          rating: "B",
        },
        {
          name: "Generated",
          path: `${REPO_ROOT}/app/models/order.generated.rb`,
          smells: [],
          churn: 1,
          committed_at: null,
          complexity: 1,
          duplication: 0,
          methods_count: 1,
          cost: 0.5,
          rating: "A",
        },
        {
          name: "Escape",
          path: `${REPO_ROOT}/../outside.rb`,
          smells: [],
          churn: 1,
          committed_at: null,
          complexity: 1,
          duplication: 0,
          methods_count: 1,
          cost: 0.5,
          rating: "A",
        },
      ],
    };
    const analysis = okAnalysis(raw, ["vendor/", "**/*.generated.rb"]);
    expect(analysis.files.map((file) => file.path)).toEqual([
      "app/models/order.rb",
      "app/services/payment_service.rb",
    ]);
    expect(analysis.smells).toHaveLength(1);
    expect(analysis.smells[0]).toMatchObject({
      type: "NilCheck",
      file: "app/models/order.rb",
      line: 3,
      locations: [{ file: "app/models/order.rb", line: 3 }],
      relatedFiles: [],
    });
  });
});

describe("RubyCritic JSON validation", () => {
  const options = { repoRoot: REPO_ROOT, analyzedRevision: "abc1234" };

  it("returns failed instead of throwing on malformed JSON", () => {
    const malformed = parseRubyCriticJson("{not-json", options);
    expect(malformed).toMatchObject({
      status: "failed",
      reason: RUBYCRITIC_OUTPUT_MALFORMED,
      analyzedRevision: "abc1234",
    });
  });

  it("rejects malformed report shapes rather than silently dropping data", () => {
    const badReports: unknown[] = [
      null,
      { metadata: {}, analysed_modules: [], score: 1 },
      { metadata: { rubycritic: { version: "" } }, analysed_modules: [], score: 1 },
      { metadata: { rubycritic: { version: "5.0.0" } }, analysed_modules: {}, score: 1 },
      { metadata: { rubycritic: { version: "5.0.0" } }, analysed_modules: [], score: "high" },
      {
        metadata: { rubycritic: { version: "5.0.0" } },
        analysed_modules: [{ path: `${REPO_ROOT}/app/models/order.rb` }],
        score: 10,
      },
      {
        metadata: { rubycritic: { version: "5.0.0" } },
        analysed_modules: [{
          name: "Order",
          path: `${REPO_ROOT}/app/models/order.rb`,
          smells: "none",
          churn: 1,
          committed_at: null,
          complexity: 1,
          duplication: 0,
          methods_count: 1,
          cost: 1,
          rating: "A",
        }],
        score: 10,
      },
      {
        metadata: { rubycritic: { version: "5.0.0" } },
        analysed_modules: [{
          name: "Order",
          path: `${REPO_ROOT}/app/models/order.rb`,
          smells: [{
            type: "NilCheck",
            context: "Order#total",
            message: "performs a nil-check",
            cost: 0,
            locations: [{ path: `${REPO_ROOT}/app/models/order.rb`, line: "five" }],
          }],
          churn: 1,
          committed_at: null,
          complexity: 1,
          duplication: 0,
          methods_count: 1,
          cost: 1,
          rating: "A",
        }],
        score: 10,
      },
    ];
    for (const bad of badReports) {
      expect(normalizeRubyCriticReport(bad, options)).toMatchObject({
        status: "failed",
        reason: RUBYCRITIC_OUTPUT_MALFORMED,
      });
    }
  });

  it("accepts valid JSON text only after schema validation", () => {
    expect(parseRubyCriticJson(JSON.stringify(rawReport()), options).status).toBe("ok");
    expect(parseRubyCriticJson("null", options)).toMatchObject({
      status: "failed",
      reason: RUBYCRITIC_OUTPUT_MALFORMED,
    });
  });
});
