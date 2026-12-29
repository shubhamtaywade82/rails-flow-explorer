import type { RubyCriticAnalysis } from "@rails-flow-explorer/core-services";
import {
  EmptyState, FileRef, MetricCard, SectionTitle, Tag, UnavailableNotice, formatNumber,
  type OpenSource,
} from "./qualityUi.js";

interface Props {
  report: RubyCriticAnalysis;
  onOpenSource: OpenSource;
}

function smellTone(analyzer: string): "neutral" | "accent" | "warn" {
  if (analyzer === "flog") return "warn";
  if (analyzer === "flay") return "accent";
  return "neutral";
}

export function QualityRubyCritic({ report, onOpenSource }: Props) {
  if (report.status !== "ok") {
    return (
      <div className="quality-rubycritic">
        <UnavailableNotice status={report.status} reason={report.reason} />
        <EmptyState>RubyCritic did not produce an analysis for this repository.</EmptyState>
      </div>
    );
  }

  const byType = Object.entries(report.summary.smellsByType)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const maxTypeCount = Math.max(1, ...byType.map(([, count]) => count));
  const lowestRated = [...report.files]
    .sort((a, b) => b.rating.localeCompare(a.rating) || b.complexity - a.complexity)
    .slice(0, 10);
  const duplication = [...report.files].filter((file) => file.duplication > 0).sort((a, b) => b.duplication - a.duplication).slice(0, 10);
  const complexity = [...report.files].sort((a, b) => b.complexity - a.complexity).slice(0, 10);
  const churn = [...report.files].sort((a, b) => b.churn - a.churn || b.complexity - a.complexity).slice(0, 10);

  return (
    <div className="quality-rubycritic">
      <div className="quality-metric-grid">
        <MetricCard label="Score" value={formatNumber(report.score)} hint="RubyCritic overall score" />
        <MetricCard label="Rating" value={report.rating} hint="derived overall rating" />
        <MetricCard label="Files" value={String(report.summary.filesAnalyzed)} hint="analyzed modules" />
        <MetricCard label="Smells" value={String(report.summary.totalSmells)} hint="Reek / Flay / Flog findings" tone={report.summary.totalSmells > 0 ? "warn" : "ok"} />
        <MetricCard label="Avg Flog" value={formatNumber(report.summary.averageComplexity)} hint={`max ${formatNumber(report.summary.maxComplexity)}`} />
        <MetricCard label="Avg duplication" value={formatNumber(report.summary.averageDuplication)} hint={`max ${formatNumber(report.summary.maxDuplication)}`} />
        <MetricCard label="Avg churn" value={formatNumber(report.summary.averageChurn)} hint={`max ${formatNumber(report.summary.maxChurn)}`} />
        <MetricCard label="Version" value={report.version} hint="pinned RubyCritic" />
      </div>

      <div className="quality-split">
        <section className="quality-panel">
          <SectionTitle title="Lowest-rated files" hint={`${lowestRated.length} of ${report.files.length}`} />
          {lowestRated.length === 0 ? (
            <EmptyState>No files were rated by RubyCritic.</EmptyState>
          ) : (
            <ul className="quality-list">
              {lowestRated.map((file) => (
                <li key={file.path}>
                  <FileRef file={file.path} onOpenSource={onOpenSource} />
                  <span className="quality-kv-value">rating {file.rating} · Flog {formatNumber(file.complexity)} · dup {formatNumber(file.duplication)} · churn {formatNumber(file.churn)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="quality-panel">
          <SectionTitle title="Smells by type" hint={`${report.summary.totalSmells} smells`} />
          {byType.length === 0 ? (
            <EmptyState>No smells were reported by RubyCritic.</EmptyState>
          ) : (
            <div className="quality-bar-list">
              {byType.map(([type, count]) => (
                <div key={type} className="quality-bar-row">
                  <span className="quality-bar-label">{type}</span>
                  <span className="quality-bar-track"><span className="quality-bar-fill is-accent" style={{ width: `${Math.max(2, Math.round((count / maxTypeCount) * 100))}%` }} /></span>
                  <span className="quality-bar-value mono">{count}</span>
                </div>
              ))}
            </div>
          )}
          <div className="quality-chip-row">
            {Object.entries(report.summary.smellsByAnalyzer).map(([analyzer, count]) => (
              <Tag key={analyzer} tone={analyzer === "flog" ? "warn" : analyzer === "flay" ? "accent" : "neutral"}>
                {analyzer}: {count}
              </Tag>
            ))}
          </div>
        </section>
      </div>

      <div className="quality-split">
        <section className="quality-panel">
          <SectionTitle title="Duplication hotspots" hint="Flay" />
          {duplication.length === 0 ? (
            <EmptyState>No duplication hotspots were reported by RubyCritic.</EmptyState>
          ) : (
            <ul className="quality-list">
              {duplication.map((file) => (
                <li key={file.path}>
                  <FileRef file={file.path} onOpenSource={onOpenSource} />
                  <span className="quality-kv-value">duplication {formatNumber(file.duplication)} · Flog {formatNumber(file.complexity)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="quality-panel">
          <SectionTitle title="Flog complexity hotspots" hint="Flog" />
          {complexity.length === 0 ? (
            <EmptyState>No complexity hotspots were reported by RubyCritic.</EmptyState>
          ) : (
            <ul className="quality-list">
              {complexity.map((file) => (
                <li key={file.path}>
                  <FileRef file={file.path} onOpenSource={onOpenSource} />
                  <span className="quality-kv-value">Flog {formatNumber(file.complexity)} · rating {file.rating}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="quality-panel">
        <SectionTitle title="Churn vs complexity" hint={`${churn.length} files`} />
        {churn.length === 0 ? (
          <EmptyState>No churn data was reported by RubyCritic.</EmptyState>
        ) : (
          <ul className="quality-list">
            {churn.map((file) => (
              <li key={file.path}>
                <FileRef file={file.path} onOpenSource={onOpenSource} />
                <span className="quality-kv-value">churn {formatNumber(file.churn)} · Flog {formatNumber(file.complexity)} · {file.rating}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="quality-panel">
        <SectionTitle title="File findings" hint={`${report.smells.length} smells`} />
        {report.smells.length === 0 ? (
          <EmptyState>No smells were reported by RubyCritic.</EmptyState>
        ) : (
          <ul className="quality-list">
            {report.smells.map((smell, index) => (
              <li key={`${smell.file}:${smell.line ?? 0}:${index}`}>
                {smell.file ? <FileRef file={smell.file} {...(smell.line !== undefined ? { line: smell.line } : {})} onOpenSource={onOpenSource} /> : null}
                <Tag tone={smellTone(smell.analyzer)}>{smell.analyzer}</Tag>
                <strong>{smell.context || smell.type}</strong>
                <span>{smell.message}</span>
                {smell.relatedFiles.length > 0 && <span className="quality-kv-value">related: {smell.relatedFiles.join(", ")}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
