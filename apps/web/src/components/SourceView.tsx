import type { SourcePayload } from "../api/client.js";

function lineClass(content: string): string {
  const trimmed = content.trimStart();
  if (trimmed.startsWith("#")) return "tok-cmt";
  if (/^(module|class|def|private|protected|before_action|after_action|has_many|belongs_to)\b/.test(trimmed)) return "tok-kw";
  return "";
}

export interface SourceViewProps {
  source: SourcePayload;
  highlightStart?: number;
  highlightEnd?: number;
}

/** Render a source snippet with optional line highlighting for evidence inspection. */
export function SourceView({ source, highlightStart, highlightEnd }: SourceViewProps) {
  const isHighlighted = (line: number) =>
    highlightStart !== undefined && line >= highlightStart && line <= (highlightEnd ?? highlightStart);
  return (
    <pre className="source-view">
      {source.lines.map((line) => (
        <div key={line.number} className={isHighlighted(line.number) ? "source-line is-highlighted-line" : "source-line"}>
          <span className="line-num">{line.number}</span>
          <span className={lineClass(line.content)}>{line.content}</span>
        </div>
      ))}
    </pre>
  );
}
