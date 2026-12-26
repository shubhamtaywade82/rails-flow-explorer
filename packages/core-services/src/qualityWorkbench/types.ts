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
}

export interface ResolvedWorkbenchMeta {
  repository: string;
  config: RfeQualityConfig;
  toolVersion: string;
  includeUndocumentedPatterns: boolean;
}
