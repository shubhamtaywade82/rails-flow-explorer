import { useCallback, useEffect, useRef, useState } from "react";
import { fetchQualityOverview, type QualityOverviewReport } from "../api/client.js";

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === "AbortError";
}

export interface QualityReportState {
  report: QualityOverviewReport | null;
  loading: boolean;
  error: string | null;
  includeUndocumented: boolean;
  refresh: () => void;
  retry: () => void;
  toggleUndocumented: (next: boolean) => void;
}

function useQualityRequest(repoId: string) {
  const [report, setReport] = useState<QualityOverviewReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const reqRef = useRef(0);

  const fetchReport = useCallback(async (refresh: boolean, undocumented: boolean) => {
    if (!repoId) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const reqId = ++reqRef.current;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchQualityOverview(repoId, {
        query: "routes",
        refresh,
        includeUndocumented: undocumented,
        signal: controller.signal,
      });
      if (reqId === reqRef.current) setReport(data);
    } catch (err) {
      if (!isAbortError(err) && reqId === reqRef.current) {
        setError(err instanceof Error ? err.message : "Failed to analyze repository quality");
      }
    } finally {
      if (reqId === reqRef.current) setLoading(false);
    }
  }, [repoId]);

  return { report, loading, error, setReport, setLoading, setError, fetchReport, abortRef };
}

/** Fetch the whole-app quality overview once per repo revision and keep it cached across tab switches. */
export function useQualityReport(repoId: string, revision: string | undefined, active: boolean): QualityReportState {
  const request = useQualityRequest(repoId);
  const [includeUndocumented, setIncludeUndocumented] = useState(false);
  const loadedKeyRef = useRef<string | null>(null);
  const cacheKey = `${repoId}:${revision ?? ""}`;

  useEffect(() => {
    loadedKeyRef.current = null;
    request.setReport(null);
    request.setError(null);
    request.setLoading(false);
    setIncludeUndocumented(false);
    request.abortRef.current?.abort();
    return () => request.abortRef.current?.abort();
  }, [repoId, revision]);

  useEffect(() => {
    if (!active || !repoId || loadedKeyRef.current === cacheKey) return;
    loadedKeyRef.current = cacheKey;
    void request.fetchReport(false, false);
  }, [active, repoId, cacheKey, request.fetchReport]);

  const refresh = useCallback(() => {
    void request.fetchReport(true, includeUndocumented);
  }, [request.fetchReport, includeUndocumented]);

  // Retry must reuse the server cache; only the explicit Refresh button rebuilds the graph (~50s on large apps).
  const retry = useCallback(() => {
    void request.fetchReport(false, includeUndocumented);
  }, [request.fetchReport, includeUndocumented]);

  const toggleUndocumented = useCallback((next: boolean) => {
    setIncludeUndocumented(next);
    void request.fetchReport(false, next);
  }, [request.fetchReport]);

  return {
    report: request.report, loading: request.loading, error: request.error,
    includeUndocumented, refresh, retry, toggleUndocumented,
  };
}
