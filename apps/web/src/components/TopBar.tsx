import { useState, type FormEvent, type RefObject } from "react";
import {
  FolderPlus,
  GitBranch,
  Loader2,
  Moon,
  PanelLeft,
  PanelRight,
  RefreshCw,
  Search,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import type { RepoSummary } from "../api/client.js";

export interface TopBarProps {
  repos: RepoSummary[];
  selectedRepoId: string;
  query: string;
  newRepoPath: string;
  loading: boolean;
  reindexing: boolean;
  cached?: boolean;
  theme: "dark" | "light";
  filtersOpen: boolean;
  inspectorOpen: boolean;
  searchInputRef: RefObject<HTMLInputElement | null>;
  onSelectRepo: (id: string) => void;
  onQueryChange: (q: string) => void;
  onNewRepoPathChange: (p: string) => void;
  onExplore: (overrideQuery?: string) => void;
  onAddRepo: () => Promise<boolean>;
  onReindex: () => void;
  onToggleTheme: () => void;
  onToggleFilters: () => void;
  onToggleInspector: () => void;
}

function AddRepoPopover(props: {
  newRepoPath: string;
  onPathChange: (p: string) => void;
  onSubmit: (e: FormEvent) => void;
  onClose: () => void;
}) {
  return (
    <form className="popover-card" onSubmit={props.onSubmit}>
      <div className="panel-card-header">
        <h3>Register Rails Repository</h3>
        <button type="button" className="btn-ghost btn-icon" aria-label="Close add repo" onClick={props.onClose}>
          <X size={14} />
        </button>
      </div>
      <div className="popover-row">
        <input
          aria-label="Repository path"
          className="input-field mono"
          value={props.newRepoPath}
          onChange={(e) => props.onPathChange(e.target.value)}
          placeholder="/path/to/rails-app"
        />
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
        <span className={cached ? "status-pill is-cached" : "status-pill is-live"}>
          {cached ? "Cached" : "Live"}
        </span>
      )}
    </>
  );
}

function RepoSelectorGroup(props: TopBarProps & { repoOpen: boolean; onToggleRepoOpen: () => void; onSubmitRepo: (e: FormEvent) => void }) {
  const activeRepo = props.repos.find((r) => r.id === props.selectedRepoId);
  return (
    <div className="topbar-group">
      <span className="brand">
        <span className="brand-mark"><Sparkles size={14} /></span>
        <span>RAILS FLOW EXPLORER</span>
      </span>
      <select aria-label="Repository" className="select-field" value={props.selectedRepoId} onChange={(e) => props.onSelectRepo(e.target.value)}>
        {props.repos.length === 0 && <option value="">No repositories</option>}
        {props.repos.map((r) => (<option key={r.id} value={r.id}>{r.name} ({r.branch})</option>))}
      </select>
      <RepoMetaBadges {...(activeRepo ? { activeRepo } : {})} {...(props.cached !== undefined ? { cached: props.cached } : {})} />
      <button type="button" className="btn-secondary" aria-expanded={props.repoOpen} onClick={props.onToggleRepoOpen}>
        <FolderPlus size={14} />
        <span>Add Repo</span>
      </button>
      {props.repoOpen && (
        <AddRepoPopover
          newRepoPath={props.newRepoPath} onPathChange={props.onNewRepoPathChange}
          onSubmit={props.onSubmitRepo} onClose={props.onToggleRepoOpen}
        />
      )}
    </div>
  );
}

function SearchFormGroup(props: TopBarProps) {
  return (
    <form className="topbar-search" onSubmit={(e) => { e.preventDefault(); props.onExplore(); }}>
      <div className="search-input-wrap">
        <Search size={14} className="search-leading-icon" />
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
        {props.loading && <Loader2 size={14} className="spin" />}
        <span>Explore</span>
      </button>
    </form>
  );
}

function ToolbarActions(props: TopBarProps) {
  return (
    <div className="topbar-group">
      <button type="button" className="btn-secondary" disabled={props.loading || props.reindexing} onClick={props.onReindex}>
        <RefreshCw size={14} className={props.reindexing ? "spin" : ""} />
        <span>Reindex</span>
      </button>
      <button type="button" className="btn-secondary btn-icon" aria-label="Toggle theme" title="Toggle color theme" onClick={props.onToggleTheme}>
        {props.theme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
      </button>
      <button type="button" className="btn-secondary btn-icon" aria-label="Toggle filters" aria-expanded={props.filtersOpen} title="Toggle filters panel" onClick={props.onToggleFilters}>
        <PanelLeft size={14} />
      </button>
      <button type="button" className="btn-secondary btn-icon" aria-label="Toggle inspector" aria-expanded={props.inspectorOpen} title="Toggle inspector panel" onClick={props.onToggleInspector}>
        <PanelRight size={14} />
      </button>
    </div>
  );
}

/** Primary workbench header with repo controls, search bar, and drawer/theme toggles. */
export function TopBar(props: TopBarProps) {
  const [repoOpen, setRepoOpen] = useState(false);

  async function submitRepo(event: FormEvent): Promise<void> {
    event.preventDefault();
    const ok = await props.onAddRepo();
    if (ok) setRepoOpen(false);
  }

  return (
    <header className="topbar">
      <RepoSelectorGroup {...props} repoOpen={repoOpen} onToggleRepoOpen={() => setRepoOpen((v) => !v)} onSubmitRepo={(e) => void submitRepo(e)} />
      <SearchFormGroup {...props} />
      <ToolbarActions {...props} />
    </header>
  );
}
