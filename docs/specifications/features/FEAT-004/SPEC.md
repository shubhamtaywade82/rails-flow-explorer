# FEAT-004: High-Craft Visual Polish & MCP Trace Console

## Overview
Upgrade `rails-flow-explorer`'s `apps/web` UI inspired by the dark-IDE interactive prototype: add provider evidence badges on canvas nodes, animated connected edges on selection, a floating canvas stats overlay, a `Metadata` tab in `InspectorDrawer`, a collapsible bottom `MCP Trace` session console, a grouped component navigator in `FilterSidebar`, and resolve all remaining ESLint `max-lines-per-function` warnings.

## Problem
While functional, the canvas nodes do not surface per-provider evidence badges, the inspector lacks a dedicated `Metadata` tab, there is no session-level `MCP Trace` console showing query/source activity, and 3 helper functions exceed the 35-line ESLint threshold.

## Scope

### In Scope
- Add provider badges (`rails`, `codegraph`, `tree`) on `RailsNodeCard`, animated connected edges on node selection, and a floating canvas stats overlay (`Files`, `Symbols`, `Data`, `Edges`) in `FlowCanvas.tsx` and `dagreLayout.ts`.
- Add `metadata` tab to `InspectorDrawer.tsx` displaying node metadata and graph context (`repository`, `revision`, `generatedAt`, `providers`).
- Add `apps/web/src/components/McpTraceConsole.tsx` displaying timestamped session trace entries (graph fetch, source inspection, mode changes, reindex) with clear and collapse controls.
- Add grouped component navigator (`Entry Points`, `Controllers`, `Services`, `Models / Data`, `Background / Tests`) in `FilterSidebar.tsx` and split over-length functions across `App.tsx`, `FilterSidebar.tsx`, and `useWorkbenchData.ts` for zero ESLint warnings.

### Out of Scope
- Backend API changes or new MCP server integrations.
- Hardcoded mock graphs replacing live server data.

## Acceptance Criteria
- **ACC-001**: `FlowCanvas` renders provider badges on nodes, floating canvas stats (`Files`, `Symbols`, `Data`, `Edges`), and highlights connected edges on selection.
- **ACC-002**: `InspectorDrawer` renders a `metadata` tab showing node metadata and graph context, and `McpTraceConsole` logs live session events with clear/collapse controls.
- **ACC-003**: `FilterSidebar` renders grouped component navigation, and `pnpm test`, `pnpm lint` (0 errors, 0 warnings), `pnpm typecheck`, and `pnpm build` all pass.
