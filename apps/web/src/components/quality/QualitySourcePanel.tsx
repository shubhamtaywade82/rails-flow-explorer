import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { fetchSource, type SourcePayload } from "../../api/client.js";
import { SourceView } from "../SourceView.js";
import type { SourceTarget } from "./qualityUi.js";

interface QualitySourcePanelProps {
  repoId: string;
  target: SourceTarget;
  onClose: () => void;
}

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === "AbortError";
}

function useEscapeKey(onClose: () => void): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);
}

function useSourceWindow(repoId: string, target: SourceTarget) {
  const [source, setSource] = useState<SourcePayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const line = target.line;
    const range = line !== undefined ? { startLine: Math.max(1, line - 15), endLine: line + 30 } : {};
    setSource(null);
    setLoading(true);
    setError(null);
    fetchSource(repoId, target.file, { ...range, signal: controller.signal })
      .then((data) => { setSource(data); setLoading(false); })
      .catch((err: unknown) => {
        if (isAbortError(err)) return;
        setError(err instanceof Error ? err.message : "Failed to load source");
        setLoading(false);
      });
    return () => controller.abort();
  }, [repoId, target.file, target.line]);

  return { source, error, loading };
}

/** Side panel that loads a source window around a finding's file and line. */
export function QualitySourcePanel({ repoId, target, onClose }: QualitySourcePanelProps) {
  const { source, error, loading } = useSourceWindow(repoId, target);
  useEscapeKey(onClose);
  return (
    <aside className="quality-source-panel" aria-label="Finding source">
      <div className="quality-source-head">
        <div>
          <strong>{target.label ?? "Source"}</strong>
          <p className="muted-path">{target.file}{target.line !== undefined ? `:${target.line}` : ""}</p>
        </div>
        <button type="button" className="btn-ghost btn-icon" aria-label="Close source panel" onClick={onClose}><X size={14} /></button>
      </div>
      <div className="quality-source-body">
        {loading && <p className="muted">Loading source…</p>}
        {error && <div className="error-box" role="alert">{error}</div>}
        {!loading && !error && source && (
          <>
            <p className="muted-path">{source.file} · lines {source.startLine}–{source.endLine} of {source.totalLines}</p>
            <SourceView
              source={source}
              {...(target.line !== undefined ? { highlightStart: target.line, highlightEnd: target.line } : {})}
            />
          </>
        )}
      </div>
    </aside>
  );
}
