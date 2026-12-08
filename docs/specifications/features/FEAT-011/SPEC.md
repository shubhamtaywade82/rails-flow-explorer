# FEAT-011: Unified Architectural Workbench UI/UX

## Overview
Reshape `apps/web` into an intentional, studio-grade Ruby on Rails architectural cartography workbench combining dual native themes (*Signal Box* dark default and *Ruby Vellum & Ink* light), bundled typography (`IBM Plex Sans` and `IBM Plex Mono`), a consolidated single-row header with a `⌘K` command palette, an activity-rail tabbed left drawer, signal-locked graph illumination, a wide line-highlighted Ruby source inspector, and a collapsed-by-default status/trace footer.

## Problem
The current workbench UI shows several template defaults and layout bottlenecks:
- Generic dark-mode `#0b0d12` + `#6366f1` indigo palette paired with unloaded `"Inter"` and `"JetBrains Mono"` font declarations.
- Six stacked `.panel-card` boxes in `FilterSidebar.tsx` competing for space with graph nodes, plus duplicate telemetry (`MetricsCard` repeating `CanvasStatsOverlay`).
- Three stacked horizontal bars (`TopBar`, `ModeBar`, expanded `McpTraceConsole`) squeezing canvas height, and a narrow `380px` inspector where Ruby lines wrap/scroll without highlighting the active `startLine`–`endLine` symbol span.
- Tracked ALL-CAPS headings, middle-dot metadata strings (`Edge · calls`), passive empty copy (`Analyzing Rails codebase…`), overlapping bottom-left canvas controls, and undefined CSS variables (`--border`, `--bg-panel`) on `.discover-item`.

## Reuse Decisions
| Capability | Decision | Evidence |
|---|---|---|
| Session-authenticated REST API client (`listRepos`, `discoverRepos`, `registerRepo`, `fetchGraph`, `fetchSource`, `findShortestPathApi`, `reindexRepo`) | reuse | `apps/web/src/api/client.ts:47-148` |
| Workbench state hook (`useWorkbenchData` repo registry, graph AbortController, URL deep-link hydration, source & trace state) | reuse | `apps/web/src/hooks/useWorkbenchData.ts:208-217` |
| Graph traversal & reachability helpers (`NODE_KINDS`, `CONFIDENCE_LEVELS`, `findReachableSources`, `findReachableTargets`) | reuse | `packages/graph-core/src/index.ts:1-2` |
| Dagre flow layout & confidence-encoded node/edge styling (`buildFlowLayout`, `NODE_KIND_META`, `EDGE_COLORS`) | extend | `apps/web/src/layout/dagreLayout.ts:21-169` |
| Single-row workbench header & repository discovery popover | extend | `apps/web/src/components/TopBar.tsx:113-210` |
| Left navigation, layer/confidence filtering, and call path finder | extend | `apps/web/src/components/FilterSidebar.tsx:40-294` |
| Interactive React Flow canvas, HUD, and Impact Blast Radius overlay | extend | `apps/web/src/components/FlowCanvas.tsx:81-252` |
| Selection inspector, Ruby source viewer, relationships, evidence, metadata | extend | `apps/web/src/components/InspectorDrawer.tsx:22-300` |
| Ordered sequence timeline & bottom MCP trace console | extend | `apps/web/src/components/SequencePanel.tsx:51-88`, `apps/web/src/components/McpTraceConsole.tsx:29-64` |
| Global keyboard command palette (`⌘K` symbol/repo/mode/preset switcher) | new | `apps/web/src/App.tsx:60-73` |
| Local bundled font assets (`IBM Plex Sans`, `IBM Plex Mono`) & dual-theme design tokens | extend | `apps/web/src/styles.css:1-246`, `apps/web/src/main.tsx:1-11` |

## Scope

### In Scope
- Bundle `@fontsource/ibm-plex-sans` and `@fontsource/ibm-plex-mono` in `apps/web` and define dual-theme tokens for *Signal Box* dark (`#15181E`, `#1C2028`, `#232833`, `#E4E8F0`, `#2BB8A6`, `#E09B3D`) and *Ruby Vellum & Ink* light (`#F5F6F8`, `#FFFFFF`, `#121722`, `#525E70`, `#A91D3A`, `#1E4FD6`).
- Fix undefined CSS custom properties on `.discover-item`, remove `text-transform: uppercase` and middle-dot `·` template strings, and replace boxed sidebar cards with hairline-divided panels.
- Consolidate `TopBar` and `ModeBar` into one primary header row and add a `⌘K` `CommandPalette` modal for searching loaded symbols, switching modes/repositories, and running starter queries (`routes`, `authentication`, `jobs`).
- Refactor `FilterSidebar` into a `44px` activity icon rail + focused drawer (`Symbols`, `Filters`, `Path`) and remove the duplicate sidebar `MetricsCard`.
- Upgrade `FlowCanvas` (`RailsNodeCard` hairline hierarchy, unified bottom-left controls/legend dock, signal-locked edge/node dimming, actionable empty/loading onboarding presets) and `SequencePanel` (actor summary strip alongside timeline steps).
- Widen desktop `InspectorDrawer` (`~440px` / `38vw`), highlight `startLine`–`endLine` rows in `SourceTab`, surface quick caller/test links, and default `McpTraceConsole` to a compact `28px` collapsed status footer.

### Out of Scope
- Backend REST API endpoints, `graph-core` schema changes, or MCP server/adapter changes.
- Storyline block grouping or Ruby AST parser changes planned in `docs/plans/semantic-storyline-roadmap.md`.
- External runtime CDN font links.

## Functional Requirements
- REQ-001: `apps/web` shall load local `IBM Plex Sans` and `IBM Plex Mono` fonts and apply the *Signal Box* (dark default) and *Ruby Vellum & Ink* (light) CSS token palettes cleanly, including valid tokens on `.discover-item`.
- REQ-002: `TopBar` shall unify repo controls, query input, and explorer mode tabs into a single header row using sentence-case labels, and open a `CommandPalette` overlay on `⌘K` or header trigger for symbol jump, mode switch, repo switch, and preset queries.
- REQ-003: `FilterSidebar` shall expose a `44px` activity rail switching between `Symbols` (quick-jump + grouped navigator), `Filters` (layers + confidence), and `Path` (path finder) panels without duplicating the canvas telemetry block.
- REQ-004: `FlowCanvas` and `dagreLayout` shall illuminate connected/path edges using semantic confidence colors, dim unrelated nodes (`opacity: 0.25`), render a unified bottom-left controls + legend dock, and display actionable empty/loading states with starter query presets.
- REQ-005: `InspectorDrawer` shall render a wider desktop source/inspector pane, highlight lines within the active `startLine`–`endLine` span with `.is-highlighted-line`, expose quick caller/test navigation chips, and format edge titles without middle dots (`Edge: <kind>`).
- REQ-006: `McpTraceConsole` shall initialize collapsed as a compact footer status strip showing trace count and latest event preview, expanding on click; `SequencePanel` shall display an actor summary bar above the ordered timeline.
- REQ-007: All workspace files remain at or under 300 lines and functions at or under 30 lines (zero ESLint warnings/errors).

## Non-Functional Requirements
- NFR-001: Zero external network calls for typography or icons (100% local-first assets).
- NFR-002: Full keyboard accessibility (`focus-visible`, `Esc` dismissal for popovers/command palette, ARIA labels/roles on rail tabs, dialogs, and controls) and `prefers-reduced-motion` support.
- NFR-003: All four repository verification commands (`pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm build`) and `kit verify` pass with zero warnings.

## Acceptance Criteria
- ACC-001: `styles.css` defines *Signal Box* dark and *Ruby Vellum & Ink* light token palettes, bundles `IBM Plex Sans`/`IBM Plex Mono`, removes `text-transform: uppercase`, and uses valid `--border-subtle`/`--bg-elevated` tokens on `.discover-item`; `dagreLayout` emits `#2bb8a6`/`#e09b3d` confidence colors and `0.25` dimmed opacity.
- ACC-002: `TopBar` renders repo selector, query input, and mode buttons in one unified header with sentence-case labels, and `⌘K` (or palette trigger) opens `CommandPalette` allowing keyboard/click jump to symbols, modes, and starter queries.
- ACC-003: `FilterSidebar` switches cleanly between `Symbols`, `Filters`, and `Path` rail tabs, hides the redundant sidebar `Graph Telemetry` card, and preserves `Only`/`All`, confidence filtering, symbol quick-jump, and shortest-path finding.
- ACC-004: `FlowCanvas` renders unified bottom-left controls + legend dock and actionable onboarding query presets when empty/no results; `SequencePanel` renders actor summary chips above the interactive timeline.
- ACC-005: `InspectorDrawer` highlights lines inside `startLine`–`endLine` with `.is-highlighted-line`, renders `Edge: <kind>` (no middle dot), shows quick caller/test chips, and `McpTraceConsole` starts collapsed (`aria-expanded="false"`) and expands to show trace logs and `Clear`.
- ACC-006: `pnpm test`, `pnpm lint` (0 errors, 0 warnings), `pnpm typecheck`, `pnpm build`, and `kit verify` pass.

## Risks
- RISK-001 (low): Restructuring `FilterSidebar` into tabs and collapsing `McpTraceConsole` changes DOM visibility defaults; existing UI integration tests in `apps/web/test/App.test.tsx` must be updated in lockstep to test the tabbed rail and expandable trace footer.

## Open Questions
- Q-001: Which default theme applies before user toggle? Decision: Dark (*Signal Box*) remains default to preserve existing `data-theme="dark"` behavior, with Light (*Ruby Vellum & Ink*) via toggle. (resolved)
- Q-002: Which ticket ID should track this UI/UX feature? Decision: `FEAT-011`, leaving `FEAT-010` free for Storyline S0 in `docs/plans/semantic-storyline-roadmap.md`. (resolved)
