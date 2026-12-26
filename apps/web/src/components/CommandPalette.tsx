import { useEffect, useMemo, useRef, useState } from "react";
import type { GraphNode } from "@rails-flow-explorer/graph-core";
import { Command, Search, X } from "lucide-react";
import type { RepoSummary } from "../api/client.js";
import { NODE_KIND_META } from "../layout/dagreLayout.js";
import type { WorkbenchMode } from "./TopBar.js";

export interface PaletteModeOption {
  id: WorkbenchMode;
  label: string;
}

export interface CommandPaletteProps {
  open: boolean;
  nodes: GraphNode[];
  repos: RepoSummary[];
  modes: PaletteModeOption[];
  onClose: () => void;
  onSelectNode: (node: GraphNode) => void;
  onSelectMode: (mode: WorkbenchMode) => void;
  onSelectRepo: (repoId: string) => void;
  onRunQuery: (query: string) => void;
}

const STARTER_QUERIES = ["routes", "authentication", "jobs", "webhooks"];

interface PaletteAction {
  id: string;
  group: string;
  label: string;
  hint: string;
  dotColor?: string;
  run: () => void;
}

function buildSymbolActions(props: CommandPaletteProps, match: (t: string) => boolean): PaletteAction[] {
  return props.nodes
    .filter((n) => match(`${n.label} ${n.file ?? ""}`))
    .slice(0, 8)
    .map((n) => ({
      id: `node:${n.id}`,
      group: "Symbols",
      label: n.label,
      hint: n.file ?? NODE_KIND_META[n.kind].label,
      dotColor: NODE_KIND_META[n.kind].color,
      run: () => props.onSelectNode(n),
    }));
}

function buildPaletteActions(props: CommandPaletteProps, needle: string): PaletteAction[] {
  const match = (text: string) => !needle || text.toLowerCase().includes(needle);
  const queryActions: PaletteAction[] = STARTER_QUERIES.filter(match).map((q) => ({
    id: `query:${q}`,
    group: "Starter queries",
    label: `Explore query: ${q}`,
    hint: "feature graph",
    run: () => props.onRunQuery(q),
  }));
  const modeActions: PaletteAction[] = props.modes.filter((m) => match(m.label)).map((m) => ({
    id: `mode:${m.id}`,
    group: "Modes",
    label: m.label,
    hint: "switch view",
    run: () => props.onSelectMode(m.id),
  }));
  const repoActions: PaletteAction[] = props.repos.filter((r) => match(`${r.name} ${r.branch}`)).map((r) => ({
    id: `repo:${r.id}`,
    group: "Repositories",
    label: r.name,
    hint: r.branch,
    run: () => props.onSelectRepo(r.id),
  }));
  return [...buildSymbolActions(props, match), ...queryActions, ...modeActions, ...repoActions];
}

function PaletteGroupList({ actions, onPick }: { actions: PaletteAction[]; onPick: (a: PaletteAction) => void }) {
  if (actions.length === 0) return <p className="muted-path" style={{ padding: "8px 12px" }}>No matching commands or symbols.</p>;
  const groups = new Map<string, PaletteAction[]>();
  for (const action of actions) {
    const bucket = groups.get(action.group) ?? [];
    bucket.push(action);
    groups.set(action.group, bucket);
  }
  return (
    <div className="palette-results">
      {[...groups.entries()].map(([group, items]) => (
        <div key={group}>
          <div className="palette-group-title">{group}</div>
          {items.map((item) => (
            <button key={item.id} type="button" className="palette-item" onClick={() => onPick(item)}>
              <span className="filter-item">
                {item.dotColor ? <span className="kind-dot" style={{ background: item.dotColor }} /> : <Command size={12} />}
                <span>{item.label}</span>
              </span>
              <span className="nav-item-meta">{item.hint}</span>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

function PaletteSearchBar(props: {
  inputRef: React.RefObject<HTMLInputElement | null>;
  search: string;
  onChange: (value: string) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  onClose: () => void;
}) {
  return (
    <div className="palette-input-row">
      <Search size={14} className="muted-path" aria-hidden="true" />
      <input
        ref={props.inputRef} aria-label="Command palette search" className="palette-input"
        value={props.search} onChange={(e) => props.onChange(e.target.value)} onKeyDown={props.onKeyDown}
        placeholder="Jump to symbol, switch mode, or run a starter query…"
      />
      <button type="button" className="btn-ghost btn-icon" aria-label="Close command palette" onClick={props.onClose}><X size={14} /></button>
    </div>
  );
}

/** Modal command palette (Cmd/Ctrl+K) for symbols, preset queries, modes, and repositories. */
export function CommandPalette(props: CommandPaletteProps) {
  const [search, setSearch] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (props.open) { setSearch(""); inputRef.current?.focus(); } }, [props.open]);
  const actions = useMemo(() => buildPaletteActions(props, search.trim().toLowerCase()), [props, search]);
  if (!props.open) return null;
  const activate = (action: PaletteAction) => { action.run(); props.onClose(); };
  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") { event.preventDefault(); props.onClose(); }
    if (event.key === "Enter" && actions[0]) { event.preventDefault(); activate(actions[0]); }
  };
  return (
    <div className="palette-backdrop" onClick={props.onClose}>
      <div className="palette-dialog" role="dialog" aria-modal="true" aria-label="Command palette" onClick={(e) => e.stopPropagation()}>
        <PaletteSearchBar inputRef={inputRef} search={search} onChange={setSearch} onKeyDown={handleKeyDown} onClose={props.onClose} />
        <PaletteGroupList actions={actions} onPick={activate} />
      </div>
    </div>
  );
}
