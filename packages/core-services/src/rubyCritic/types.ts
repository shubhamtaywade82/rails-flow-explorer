export type RubyCriticStatus = "ok" | "unavailable" | "failed" | "disabled";

/** RubyCritic attributes smell types to one of its three bundled analysers. */
export type RubyCriticAnalyzer = "reek" | "flay" | "flog";

export interface RubyCriticSourceLocation {
  /** Repository-relative POSIX path. */
  file: string;
  line?: number;
}

export interface RubyCriticFile {
  name: string;
  /** Repository-relative POSIX path. */
  path: string;
  rating: string;
  /** Flog complexity; deliberately distinct from RFE's Prism cyclomatic complexity. */
  complexity: number;
  duplication: number;
  churn: number;
  methodsCount: number;
  cost: number;
  committedAt?: string;
}

export interface RubyCriticSmell {
  type: string;
  analyzer: RubyCriticAnalyzer;
  rule: string;
  context: string;
  message: string;
  /** Primary repository-relative location. */
  file: string;
  line?: number;
  locations: RubyCriticSourceLocation[];
  relatedFiles: string[];
  cost: number;
  score?: number;
  status?: string;
  fingerprint: string;
}

export interface RubyCriticSummary {
  filesAnalyzed: number;
  totalSmells: number;
  rating: string;
  averageComplexity: number;
  maxComplexity: number;
  averageDuplication: number;
  maxDuplication: number;
  averageChurn: number;
  maxChurn: number;
  smellsByAnalyzer: Record<RubyCriticAnalyzer, number>;
  smellsByType: Record<string, number>;
}

export interface RubyCriticAnalysisOk {
  status: "ok";
  version: string;
  analyzedRevision: string;
  generatedAt: string;
  score: number;
  rating: string;
  files: RubyCriticFile[];
  smells: RubyCriticSmell[];
  summary: RubyCriticSummary;
  diagnostics: string[];
}

export interface RubyCriticAnalysisProblem {
  status: "unavailable" | "failed" | "disabled";
  reason: string;
  analyzedRevision: string;
  generatedAt: string;
  diagnostics: string[];
}

export type RubyCriticAnalysis = RubyCriticAnalysisOk | RubyCriticAnalysisProblem;
