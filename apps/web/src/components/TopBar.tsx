import { useState, type FormEvent, type RefObject } from "react";
import type { ExplorerMode } from "@rails-flow-explorer/graph-core";
import {
  Command,
  FolderPlus,
  GitBranch,
  Loader2,
  Moon,
  PanelLeft,
  PanelRight,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  X,
  type LucideIcon,
} from "lucide-react";
import type { DiscoveredRepo, RepoSummary } from "../api/client.js";

export type WorkbenchMode = ExplorerMode | "quality";

export interface HeaderModeItem {
  id: WorkbenchMode;
  label: string;
  icon: LucideIcon;
}

export interface TopBarProps {
  repos: RepoSummary[];
  selectedRepoId: string;
  query: string;
  newRepoPath: string;
  scanRoot: string;
  discoveredRepos: DiscoveredRepo[];
  scanning: boolean;
  loading: boolean;
  reindexing: boolean;
  cached?: boolean;
  theme: "dark" | "light";
  filtersOpen: boolean;
  inspectorOpen: boolean;
  mode: WorkbenchMode;
  modes: HeaderModeItem[];
  sequenceCount: number;
  focusLabel?: string;
  searchInputRef: RefObject<HTMLInputElement | null>;
  onSelectRepo: (id: string) => void;
  onQueryChange: (q: string) => void;
  onNewRepoPathChange: (p: string) => void;
  onScanRootChange: (r: string) => void;
  onScanRepos: () => void;
  onExplore: (overrideQuery?: string) => void;
  onAddRepo: (explicitPath?: string) => Promise<boolean>;
  onReindex: () => void;
  onToggleTheme: () => void;
  onToggleFilters: () => void;
  onToggleInspector: () => void;
  onModeChange: (m: WorkbenchMode) => void;
  onClearFocus: () => void;
  onOpenPalette: () => void;
}

function DiscoveredRepoList({ discoveredRepos, onSelect }: { discoveredRepos: DiscoveredRepo[]; onSelect: (path: string) => void }) {
  if (discoveredRepos.length === 0) return null;
  return (
    <ul className="discover-list">
      {discoveredRepos.map((repo) => (
        <li key={repo.path}>
          <button type="button" className="discover-item" onClick={() => onSelect(repo.path)}>
            <span><strong>{repo.name}</strong> <span className="muted-path">({repo.branch})</span></span>
            <span className="solo-btn">{repo.alreadyRegistered ? "Open" : "Register"}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function AddRepoPopover(props: {
  newRepoPath: string;
  scanRoot: string;
  discoveredRepos: DiscoveredRepo[];
  scanning: boolean;
  onPathChange: (p: string) => void;
  onScanRootChange: (r: string) => void;
  onScan: () => void;
  onSelectDiscovered: (path: string) => void;
  onSubmit: (e: FormEvent) => void;
  onClose: () => void;
}) {
  return (
    <form className="popover-card" onSubmit={props.onSubmit}>
      <div className="panel-card-header">
        <h3>Register Rails repository</h3>
        <button type="button" className="btn-ghost btn-icon" aria-label="Close add repo" onClick={props.onClose}><X size={14} /></button>
      </div>
      <div className="popover-row">
        <input aria-label="Scan directory" className="input-field mono" value={props.scanRoot} onChange={(e) => props.onScanRootChange(e.target.value)} placeholder="~/projects" />
        <button type="button" className="btn-secondary" disabled={props.scanning} onClick={props.onScan}>{props.scanning ? "Scanning…" : "Scan"}</button>
      </div>
      <DiscoveredRepoList discoveredRepos={props.discoveredRepos} onSelect={props.onSelectDiscovered} />
      <div className="popover-row">
        <input aria-label="Repository path" className="input-field mono" value={props.newRepoPath} onChange={(e) => props.onPathChange(e.target.value)} placeholder="/path/to/rails-app" />
        <button type="submit" className="btn-primary">Register</button>
      </div>
    </form>
  );
}

function RepoMetaBadges({ activeRepo, cached }: { activeRepo?: RepoSummary; cached?: boolean }) {
  return (
    <>
      {activeRepo && (
        <span className="status-pill" title={activeRepo.path}>
          <GitBranch size={11} />
          <span>{activeRepo.revision}</span>
        </span>
      )}
      {cached !== undefined && (
        <span className={cached ? "status-pill is-cached" : "status-pill is-live"}>{cached ? "Cached" : "Live"}</span>
      )}
    </>
  );
}

function RepoSelectorGroup(props: TopBarProps & { repoOpen: boolean; onToggleRepoOpen: () => void; onSubmitRepo: (e: FormEvent) => void }) {
  const activeRepo = props.repos.find((r) => r.id === props.selectedRepoId);
  return (
    <div className="topbar-group">
      <span className="brand">
        <span className="brand-mark"><Sparkles size={13} /></span>
        <span>Rails Flow Explorer</span>
      </span>
      <select aria-label="Repository" className="select-field" value={props.selectedRepoId} onChange={(e) => props.onSelectRepo(e.target.value)}>
        {props.repos.length === 0 && <option value="">No repositories</option>}
        {props.repos.map((r) => (<option key={r.id} value={r.id}>{r.name} ({r.branch})</option>))}
      </select>
      <RepoMetaBadges {...(activeRepo ? { activeRepo } : {})} {...(props.cached !== undefined ? { cached: props.cached } : {})} />
      <button type="button" className="btn-secondary" aria-expanded={props.repoOpen} onClick={props.onToggleRepoOpen}>
        <FolderPlus size={13} />
        <span>Add Repo</span>
      </button>
      {props.repoOpen && (
        <AddRepoPopover
          newRepoPath={props.newRepoPath} scanRoot={props.scanRoot}
          discoveredRepos={props.discoveredRepos} scanning={props.scanning}
          onPathChange={props.onNewRepoPathChange} onScanRootChange={props.onScanRootChange}
          onScan={props.onScanRepos}
          onSelectDiscovered={(path) => { void props.onAddRepo(path).then((ok) => { if (ok) props.onToggleRepoOpen(); }); }}
          onSubmit={props.onSubmitRepo} onClose={props.onToggleRepoOpen}
        />
      )}
    </div>
  );
}

function InlineModeTabs(props: TopBarProps) {
  return (
    <nav className="mode-tabs mode-tabs-inline" aria-label="Explorer modes">
      {props.modes.map((m) => {
        const Icon = m.icon;
        return (
          <button key={m.id} type="button" aria-label={m.label} className={props.mode === m.id ? "mode-btn is-active" : "mode-btn"} onClick={() => props.onModeChange(m.id)}>
            <Icon size={12} aria-hidden="true" />
            <span>{m.label}</span>
            {m.id === "sequence_view" && props.sequenceCount > 0 && <span className="mode-count" aria-hidden="true">{props.sequenceCount}</span>}
          </button>
        );
      })}
    </nav>
  );
}

function SearchFormGroup(props: TopBarProps) {
  return (
    <form className="topbar-search" onSubmit={(e) => { e.preventDefault(); props.onExplore(); }}>
      <div className="search-input-wrap">
        <Search size={13} className="search-leading-icon" />
        <input
          ref={props.searchInputRef}
          aria-label="Feature query"
          className="input-field"
          value={props.query}
          onChange={(e) => props.onQueryChange(e.target.value)}
          placeholder="Feature, route, model, or symbol…"
        />
        <span className="kbd-hint">/</span>
      </div>
      <button type="submit" className="btn-primary" disabled={props.loading}>
        {props.loading && <Loader2 size={13} className="spin" />}
        <span>Explore</span>
      </button>
    </form>
  );
}

function QualityContext() {
  return (
    <div className="topbar-quality-context">
      <ShieldCheck size={13} aria-hidden="true" />
      <span>Whole-app quality analysis</span>
    </div>
  );
}

function ToolbarActions(props: TopBarProps) {
  const explorer = props.mode !== "quality";
  return (
    <div className="topbar-group">
      {explorer && props.focusLabel && (
        <div className="focus-pill">
          <span>Focused: {props.focusLabel}</span>
          <button type="button" className="btn-ghost btn-icon" aria-label="Clear focus" onClick={props.onClearFocus}><X size={12} /></button>
        </div>
      )}
      <button type="button" className="btn-secondary" aria-label="Command palette" title="Open command palette (Ctrl/Cmd+K)" onClick={props.onOpenPalette}>
        <Command size={13} />
        <span className="mono">⌘K</span>
      </button>
      <button type="button" className="btn-secondary" disabled={props.loading || props.reindexing} onClick={props.onReindex}>
        <RefreshCw size={13} className={props.reindexing ? "spin" : ""} />
        <span>Reindex</span>
      </button>
      <button type="button" className="btn-secondary btn-icon" aria-label="Toggle theme" title="Toggle color theme" onClick={props.onToggleTheme}>
        {props.theme === "dark" ? <Sun size={13} /> : <Moon size={13} />}
      </button>
      {explorer && (
        <>
          <button type="button" className="btn-secondary btn-icon" aria-label="Toggle filters" aria-expanded={props.filtersOpen} title="Toggle filters panel" onClick={props.onToggleFilters}>
            <PanelLeft size={13} />
          </button>
          <button type="button" className="btn-secondary btn-icon" aria-label="Toggle inspector" aria-expanded={props.inspectorOpen} title="Toggle inspector panel" onClick={props.onToggleInspector}>
            <PanelRight size={13} />
          </button>
        </>
      )}
    </div>
  );
}

/** Consolidated single-row workbench header with repo switcher, search, embedded mode tabs, and palette trigger. */
export function TopBar(props: TopBarProps) {
  const [repoOpen, setRepoOpen] = useState(false);

  async function submitRepo(event: FormEvent): Promise<void> {
    event.preventDefault();
    const ok = await props.onAddRepo();
    if (ok) setRepoOpen(false);
  }

  function toggleRepoPopover(): void {
    const next = !repoOpen;
    setRepoOpen(next);
    if (next && props.discoveredRepos.length === 0) props.onScanRepos();
  }

  return (
    <header className="topbar">
      <RepoSelectorGroup {...props} repoOpen={repoOpen} onToggleRepoOpen={toggleRepoPopover} onSubmitRepo={(e) => void submitRepo(e)} />
      {props.mode === "quality" ? <QualityContext /> : <SearchFormGroup {...props} />}
      <InlineModeTabs {...props} />
      <ToolbarActions {...props} />
    </header>
  );
}
