import type { QualityOverviewReport } from "../qualityOverview.js";
import type { WorkbenchDetail } from "./detailModel.js";
import { complexityDetails, deadCodeDetails, gateDetails, solidDetails } from "./detailsGate.js";
import { couplingDetails, cycleDetails } from "./detailsGraph.js";
import { patternDetails, testDetails } from "./detailsSignals.js";
import { rubyCriticDetails } from "./detailsRubyCritic.js";

export type {
  AnalyzerId, AnalyzerMeta, DetailBadge, DetailMetric, GateCategoryId, WorkbenchDetail,
} from "./detailModel.js";
export { ANALYZERS, GATE_CATEGORIES, analyzerMeta, gateCategory } from "./detailModel.js";

/** Build every inspector detail record from the same report the static views render. */
export function buildWorkbenchDetails(report: QualityOverviewReport): Record<string, WorkbenchDetail> {
  return {
    ...gateDetails(report),
    ...complexityDetails(report.complexity),
    ...solidDetails(report.solid),
    ...deadCodeDetails(report.deadCode),
    ...cycleDetails(report.cycles),
    ...couplingDetails(report.coupling),
    ...patternDetails(report.patterns),
    ...testDetails(report.testQuality),
    ...rubyCriticDetails(report),
  };
}
