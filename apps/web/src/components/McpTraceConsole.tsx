import { useState } from "react";
import { ChevronDown, ChevronUp, Terminal, Trash2 } from "lucide-react";

export interface TraceEntry {
  id: string;
  time: string;
  source: string;
  action: string;
  detail: string;
}

interface McpTraceConsoleProps {
  entries: TraceEntry[];
  onClear: () => void;
}

function TraceRow({ entry }: { entry: TraceEntry }) {
  return (
    <li className="console-row">
      <span className="console-time">{entry.time}</span>
      <span className="console-source">[{entry.source}]</span>
      <span className="console-action">{entry.action}</span>
      <span className="console-detail">{entry.detail}</span>
    </li>
  );
}

function TraceConsoleBody({ entries }: { entries: TraceEntry[] }) {
  return (
    <div className="console-body">
      {entries.length === 0 ? (
        <p className="muted-path">No trace events recorded yet.</p>
      ) : (
        <ul className="console-list">
          {entries.map((entry) => <TraceRow key={entry.id} entry={entry} />)}
        </ul>
      )}
    </div>
  );
}

/** Collapsible bottom session trace footer displaying graph, source, and mode queries. */
export function McpTraceConsole({ entries, onClear }: McpTraceConsoleProps) {
  const [collapsed, setCollapsed] = useState(true);
  const latest = entries[0];
  return (
    <section className={collapsed ? "console-strip is-collapsed" : "console-strip"} aria-label="MCP Trace console">
      <div className="console-header">
        <button type="button" className="btn-ghost console-toggle" aria-expanded={!collapsed} onClick={() => setCollapsed((v) => !v)}>
          <Terminal size={13} aria-hidden="true" />
          <span>MCP Trace</span>
          <span className="mode-count">{entries.length}</span>
          {collapsed && latest && <span className="muted-path">{latest.action}</span>}
          {collapsed ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </button>
        <button type="button" className="solo-btn" aria-label="Clear" onClick={onClear}>
          <Trash2 size={11} aria-hidden="true" />
          <span>Clear</span>
        </button>
      </div>
      {!collapsed && <TraceConsoleBody entries={entries} />}
    </section>
  );
}
