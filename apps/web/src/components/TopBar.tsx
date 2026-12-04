import type { FormEvent } from "react";
import type { RepoSummary } from "../api/client.js";

interface TopBarProps {
  repos: RepoSummary[];
  selectedRepoId: string;
  query: string;
  newRepoPath: string;
  onSelectRepo: (id: string) => void;
  onQueryChange: (q: string) => void;
  onNewRepoPathChange: (p: string) => void;
  onExplore: () => void;
  onAddRepo: (event: FormEvent) => void;
  onReindex: () => void;
}

export function TopBar(props: TopBarProps) {
  const activeRepo = props.repos.find((r) => r.id === props.selectedRepoId);
  return (
    <header className="topbar">
      <span className="brand">RAILS FLOW EXPLORER</span>
      <select aria-label="Repository" value={props.selectedRepoId} onChange={(e) => props.onSelectRepo(e.target.value)}>
        {props.repos.map((r) => (<option key={r.id} value={r.id}>{r.name} ({r.branch})</option>))}
      </select>
      {activeRepo && <span className="conf-badge">{activeRepo.revision}</span>}
      <form onSubmit={(e) => { e.preventDefault(); props.onExplore(); }}>
        <input aria-label="Feature query" value={props.query} onChange={(e) => props.onQueryChange(e.target.value)} placeholder="Feature, route, or symbol…" />
        <button type="submit" className="btn-primary">Explore</button>
      </form>
      <form onSubmit={props.onAddRepo}>
        <input value={props.newRepoPath} onChange={(e) => props.onNewRepoPathChange(e.target.value)} placeholder="/path/to/rails-app" />
        <button type="submit" className="btn-secondary">Add Repo</button>
      </form>
      <button type="button" className="btn-secondary" onClick={props.onReindex}>Reindex</button>
    </header>
  );
}
