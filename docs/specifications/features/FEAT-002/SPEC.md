# FEAT-002: Responsive & Advanced Workbench UI/UX

## Overview
Upgrade `apps/web` into a responsive, high-craft developer workbench for exploring Rails code flows. Preserve the existing Fastify and `graph-core` contracts while introducing a token-driven dark/light design system, collapsible responsive drawers for mobile/tablet/desktop viewports, a streamlined TopBar and ModeBar with focus clearing, full 15-kind node styling and neighbor dimming in React Flow, `LR`/`TB` layout orientation switching, an interactive Impact Blast Radius summary, symbol quick-jump filtering, enhanced Call Path Finder feedback, a step-navigable Sequence View, and an upgraded Inspector Drawer with Workbench Overview, syntax-styled Source copy/line-range UI, readable Relationships, and clickable Evidence navigation.

## Problem
The initial MVP workbench UI has several visual and usability gaps: a rigid three-column CSS grid that breaks below 1200px, unused `lucide-react` icons, unstyled light-mode React Flow controls on a dark canvas, uniform styling for 8 of 15 `NodeKind` values, missing rendering of `ImpactReport` payloads, no way to clear `focusNodeId` once set, raw node IDs in edge headers and relationship lists, silent empty path results, and an under-utilized empty inspector rail.

## Scope

### In Scope
- Tokenized dark-first IDE theme with persistent light-theme toggle and responsive breakpoints (`320px`, `768px`, `1024px`, `1440px`) using collapsible sidebars and overlay/bottom-sheet drawers in `apps/web`.
- Streamlined `TopBar` with repo switcher, cache/revision status, feature search with `/` / `Cmd+K` focus shortcut and quick presets, collapsible `Add Repo` popover/dialog, loading feedback, and error-safe `Reindex`.
- Upgraded `mode-bar` with icons, sequence counter, and active `focusNodeId` pill with one-click clear.
- Enhanced `FlowCanvas` and `dagreLayout` covering all 15 `NodeKind` styles, dynamic node height estimation, `LR`/`TB` orientation toggle, `Fit View` control, neighbor/path dimming, kind-colored `MiniMap`, theme-matched `Controls`, confidence legend, and interactive `ImpactReport` Blast Radius card.
- Enhanced `FilterSidebar` (4-metric telemetry, in-graph symbol quick-jump, kind counts with `All`/`Only` solo toggles, confidence swatches, Call Path Finder with swap/clear/breadcrumb/empty-path state) and `SequencePanel` (timeline spine, `Prev`/`Next` stepper, colored actor pills).
- Upgraded `InspectorDrawer` (Workbench Overview when empty, readable edge labels, `Focus Call Graph` and `Close` actions, Source line-range + copy + lightweight Ruby token coloring, readable Relationships with empty states, clickable Evidence file/line jumps).
- Comprehensive Vitest + React Testing Library coverage and full workspace verification (`test`, `lint`, `typecheck`, `build`).

### Out of Scope
- Backend Fastify route additions or `packages/graph-core` schema breaking changes.
- External syntax highlighting libraries or CSS frameworks requiring new runtime dependencies.
- Remote hosting, multi-user authentication, or write operations on target Rails repositories.

## Acceptance Criteria
- **ACC-001**: `apps/web` provides a responsive layout with collapsible Filter and Inspector drawers, a dark/light theme toggle, streamlined TopBar with collapsible Add Repo dialog, error-safe Reindex, and a clearable active focus pill in the ModeBar.
- **ACC-002**: `FlowCanvas` and `dagreLayout` render all 15 `NodeKind` styles with icons and metadata badges, support `LR`/`TB` layout toggling and `Fit View`, dim unrelated nodes/edges on selection or path highlight, style React Flow Controls/MiniMap for the active theme, and display `ImpactReport` callers and tests when present.
- **ACC-003**: `FilterSidebar` supports symbol quick-jump search, kind counts with `All`/`Only` isolation, and Call Path Finder swap/clear/breadcrumb/no-path feedback; `SequencePanel` provides step-by-step `Prev`/`Next` navigation with active step synchronization.
- **ACC-004**: `InspectorDrawer` renders a Workbench Overview when no selection is active, displays readable node/edge headers, supports Source copy and line-range headers, renders readable Relationships with empty states, jumps to Evidence file slices, and passes `pnpm test`, `pnpm lint`, `pnpm typecheck`, and `pnpm build` with zero lint warnings.
