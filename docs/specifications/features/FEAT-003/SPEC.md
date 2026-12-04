# FEAT-003: Directory Scanner & Intelligent Call Path Finder

## Overview
Enhance repository registration and Call Path Finder UX in `rails-flow-explorer` so developers can scan a local directory (such as `~` or `~/projects`) to discover and register Rails applications in one click, and filter Call Path Finder dropdown choices dynamically by directed reachability so users never select disconnected symbol pairs.

## Problem
Currently, Register Rails Repository requires manually typing an exact full path to a Rails app, and Call Path Finder lists every symbol in both Start and Target dropdowns even when no directed path exists between them, leading to `"No directed path found between selected symbols."` dead ends.

## Scope

### In Scope
- Add `findReachableTargets` and `findReachableSources` directed BFS reachability helpers in `packages/graph-core`.
- Add `apps/server/src/services/repoScanner.ts` and `GET /api/repos/discover?root=...` endpoint supporting `~`/`~/` expansion, `fs.realpath` checks, root `/` rejection (`403`), bounded depth (`maxDepth = 3`), and skipping ignored directories (`node_modules`, `.git`, `vendor`, `tmp`, `dist`, `storage`).
- Update `TopBar.tsx` `Register Rails Repository` popover with a `Scan Directory` input (default `~/projects`), `Scan` trigger, and clickable discovered Rails projects list alongside manual registration.
- Update `FilterSidebar.tsx` (`PathSelects`) and `App.tsx` so selecting a `Start` symbol filters `Target` options to reachable downstream nodes (and vice versa for `Target` -> `Start`), preventing disconnected pair selection.

### Out of Scope
- Modifying target Rails repositories or scanning outside user-requested directories automatically without explicit endpoint invocation.
- Multi-hop cross-repository path finding.

## Acceptance Criteria
- **ACC-001**: `packages/graph-core` exports `findReachableTargets` and `findReachableSources` returning exact directed downstream/upstream reachable node ID sets (excluding self).
- **ACC-002**: `apps/server` `GET /api/repos/discover?root=...` expands `~/`, refuses `/` with HTTP `403`, detects Rails apps (`config/routes.rb` + `Gemfile`) while skipping `node_modules`/`.git`, and reports `alreadyRegistered`.
- **ACC-003**: `TopBar` scans and lists discovered Rails apps with 1-click registration, and `FilterSidebar` filters Start/Target dropdowns by directed reachability and auto-clears incompatible selections.
