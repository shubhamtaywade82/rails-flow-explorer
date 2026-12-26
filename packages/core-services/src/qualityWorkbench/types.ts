import type { RfeQualityConfig } from "../configLoader.js";

export interface QualityWorkbenchMetadata {
  /** Repository display name shown in the top bar and export filename. */
  repository: string;
  /** Threshold configuration captured when the report was generated. */
  config: RfeQualityConfig;
  /** Version written into the SARIF driver and report shell. */
  toolVersion?: string;
  /** Reflects whether low-confidence pattern matches were included in the report. */
  includeUndocumentedPatterns?: boolean;
  /** Optional subset of view ids to render. Defaults to all views. */
  views?: string[];
  /** Optional cap for rendered lists and detail records. Defaults to 200. */
  maxItems?: number;
}

export interface ResolvedWorkbenchMeta {
  repository: string;
  config: RfeQualityConfig;
  toolVersion: string;
  includeUndocumentedPatterns: boolean;
  views?: string[];
  /** Optional cap for rendered lists and detail records. Defaults to 200. */
  maxItems?: number;
}
