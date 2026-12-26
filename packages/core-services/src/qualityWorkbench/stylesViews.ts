export const VIEWS_CSS = `
.view { animation: viewIn .22s ease both; content-visibility: auto; contain-intrinsic-size: 1px 4000px; }
@keyframes viewIn { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
.view-head { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; margin-bottom: 14px; }
.view-head h1 { margin: 0; font-family: var(--serif); font-size: clamp(28px, 3vw, 36px); font-weight: 500; line-height: 1.08; letter-spacing: -.01em; color: var(--ink); }
.view-head h1 em { color: var(--accent); font-style: italic; }
.view-head p { margin: 8px 0 0; max-width: 880px; color: var(--muted); font-size: 12px; line-height: 1.65; }
.view-head p code, .note-text code, .panel-note code, .scope-list code { color: var(--ink-2); font-family: var(--mono); font-size: 10.5px; background: color-mix(in srgb, var(--panel-3) 75%, transparent); padding: 1px 4px; border-radius: 4px; }
.eyebrow { font-family: var(--mono); font-size: 9.5px; letter-spacing: .16em; text-transform: uppercase; color: var(--muted); }
.metric-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(148px, 1fr)); gap: 10px; margin: 14px 0 16px; }
.mcard { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; text-align: left; min-width: 0; padding: 13px 14px 12px; border: 1px solid var(--line-soft); border-top: 2px solid var(--tone, var(--line)); border-radius: 12px; background: linear-gradient(180deg, var(--panel-2), var(--panel)); color: var(--ink); font: inherit; transition: transform .15s ease, border-color .15s ease; }
button.mcard:hover { transform: translateY(-1px); border-color: color-mix(in srgb, var(--tone, var(--accent)) 55%, var(--line)); }
.mcard-label { font-family: var(--mono); font-size: 9px; letter-spacing: .12em; text-transform: uppercase; color: var(--muted); }
.mcard-value { font-family: var(--serif); font-size: clamp(20px, 2vw, 26px); line-height: 1.15; color: var(--tone, var(--ink)); overflow-wrap: anywhere; }
.mcard-hint { font-size: 10.5px; color: var(--muted); line-height: 1.4; }
.gate-hero { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 24px; padding: 20px 24px; border-radius: 16px; border: 1px solid color-mix(in srgb, var(--err) 38%, var(--line)); background: radial-gradient(520px 220px at 16% 50%, color-mix(in srgb, var(--err) 13%, transparent), transparent 70%), linear-gradient(135deg, var(--panel-2), var(--panel)); box-shadow: var(--shadow); overflow: hidden; }
.gate-hero.is-passed { border-color: color-mix(in srgb, var(--ok) 40%, var(--line)); background: radial-gradient(520px 220px at 16% 50%, color-mix(in srgb, var(--ok) 12%, transparent), transparent 70%), linear-gradient(135deg, var(--panel-2), var(--panel)); }
.ring { position: relative; width: 124px; aspect-ratio: 1; border-radius: 50%; display: grid; place-items: center; background: conic-gradient(var(--err) 0 var(--ring-error, 0%), var(--warn) var(--ring-error, 0%) var(--ring-warning, 0%), var(--line) var(--ring-warning, 0%) 100%); }
.ring::before { content: ""; position: absolute; inset: 11px; border-radius: 50%; background: var(--panel); border: 1px solid var(--line-soft); }
.ring-inner { position: relative; text-align: center; line-height: 1.1; }
.ring-inner strong { display: block; font-family: var(--serif); font-size: 31px; font-weight: 500; color: var(--ink); }
.ring-inner span { font-family: var(--mono); font-size: 8.5px; letter-spacing: .1em; text-transform: uppercase; color: var(--muted); }
.gate-copy .display { margin: 2px 0 4px; font-family: var(--serif); font-size: clamp(42px, 5vw, 58px); font-weight: 500; line-height: 1; letter-spacing: .02em; color: var(--err); }
.gate-hero.is-passed .display { color: var(--ok); }
.lede { margin: 0 0 12px; max-width: 720px; font-size: 12.5px; line-height: 1.6; color: var(--ink-2); }
.chip-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.stat-chip { display: inline-flex; align-items: baseline; gap: 5px; padding: 5px 9px; border: 1px solid var(--line-soft); border-radius: 8px; background: color-mix(in srgb, var(--panel-2) 80%, transparent); font-family: var(--mono); font-size: 9.5px; letter-spacing: .03em; color: var(--muted); }
.stat-chip b { font-family: var(--serif); font-size: 15px; font-weight: 500; color: var(--ink); }
.gate-layout, .split-layout { display: grid; grid-template-columns: minmax(0, 1.55fr) minmax(260px, .85fr); align-items: start; gap: 14px; margin-top: 14px; }
.split-layout { grid-template-columns: minmax(0, 1.42fr) minmax(250px, .8fr); }
.view[data-view="tests"] .split-layout, .view[data-view="sarif"] .split-layout { grid-template-columns: minmax(0, 1fr) minmax(0, 1.05fr); }
.panel { min-width: 0; border: 1px solid var(--line-soft); border-radius: 14px; background: linear-gradient(180deg, var(--panel-2), var(--panel)); box-shadow: 0 10px 30px color-mix(in srgb, var(--bg) 40%, transparent); }
.panel-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 16px; border-bottom: 1px solid var(--line-soft); }
.panel-head h2 { margin: 0; font-family: var(--mono); font-size: 10px; font-weight: 600; letter-spacing: .14em; text-transform: uppercase; color: var(--muted); }
.panel-head .meta { font-family: var(--mono); font-size: 9.5px; color: var(--muted); white-space: nowrap; }
.panel-actions { display: flex; gap: 6px; flex-wrap: wrap; }
.panel-body { padding: 14px 16px 16px; }
.panel-stack { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.panel-note { margin: 0 0 10px; font-size: 11.5px; line-height: 1.6; color: var(--ink-2); }
.panel-note:last-child { margin-bottom: 0; }
.note-text { margin: 10px 0 0; font-size: 10.5px; line-height: 1.6; color: var(--muted); }
.subhead { margin: 14px 0 6px; font-family: var(--mono); font-size: 9.5px; font-weight: 600; letter-spacing: .12em; text-transform: uppercase; color: var(--muted); }
.empty-box { border: 1px dashed var(--line); border-radius: 10px; padding: 22px 16px; text-align: center; color: var(--muted); font-size: 12px; line-height: 1.6; }
.notice-box { display: flex; align-items: baseline; gap: 10px; padding: 11px 13px; margin-bottom: 12px; border-radius: 10px; border: 1px solid color-mix(in srgb, var(--tone, var(--warn)) 36%, var(--line)); background: color-mix(in srgb, var(--tone, var(--warn)) 8%, transparent); }
.notice-box strong { font-family: var(--mono); font-size: 9.5px; letter-spacing: .09em; text-transform: uppercase; color: var(--tone, var(--warn)); white-space: nowrap; }
.notice-box span { font-size: 11.5px; color: var(--ink-2); }
.filter-bar { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 10px; margin-bottom: 12px; }
.filter-field { display: flex; flex-direction: column; gap: 4px; min-width: 150px; }
.filter-field > span { font-family: var(--mono); font-size: 9px; letter-spacing: .1em; text-transform: uppercase; color: var(--muted); }
.select { height: 32px; padding: 0 8px; border-radius: 8px; border: 1px solid var(--line); background: var(--panel-3); color: var(--ink); font-size: 11.5px; max-width: 230px; }
.filter-count { margin-left: auto; align-self: center; font-family: var(--mono); font-size: 9.5px; color: var(--muted); }
.filter-chips { margin-bottom: 10px; }
.chip { padding: 5px 10px; border-radius: 999px; border: 1px solid var(--line); background: transparent; color: var(--muted); font-size: 11px; white-space: nowrap; }
.chip:hover { color: var(--ink); border-color: var(--muted); }
.chip.is-on { border-color: color-mix(in srgb, var(--accent) 55%, var(--line)); background: color-mix(in srgb, var(--accent) 14%, transparent); color: var(--ink); }
.item-list { display: flex; flex-direction: column; gap: 8px; max-height: 72vh; overflow-y: auto; padding-right: 4px; }
.item-card, .table-row, .mini-row, .sarif-result-row { content-visibility: auto; contain-intrinsic-size: 0 76px; }
.item-card { display: flex; flex-direction: column; gap: 5px; width: 100%; padding: 11px 13px; border: 1px solid var(--line-soft); border-left: 3px solid var(--tone, var(--line)); border-radius: 10px; background: var(--panel-2); color: var(--ink); text-align: left; transition: background .15s ease, border-color .15s ease; }
.item-card:hover { background: var(--panel-3); border-color: var(--line); border-left-color: var(--tone, var(--accent)); }
.item-top { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; min-width: 0; }
.spacer { flex: 1 1 auto; }
.item-title { font-family: var(--serif); font-size: 15px; font-weight: 600; line-height: 1.3; letter-spacing: .005em; color: var(--ink); overflow-wrap: anywhere; }
.item-sub { font-size: 11.5px; line-height: 1.55; color: var(--ink-2); overflow-wrap: anywhere; }
.item-foot { font-family: var(--mono); font-size: 10px; line-height: 1.55; color: var(--muted); overflow-wrap: anywhere; }
.item-loc { font-family: var(--mono); font-size: 9.5px; color: var(--muted); overflow-wrap: anywhere; }
.mini-list { display: flex; flex-direction: column; }
.mini-row { display: flex; justify-content: space-between; align-items: center; gap: 10px; width: 100%; padding: 9px 7px; border: 0; border-bottom: 1px dashed var(--line-soft); background: transparent; color: var(--ink); text-align: left; }
button.mini-row:hover { background: var(--panel-2); }
.mini-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.mini-main strong { font-size: 12px; font-weight: 600; overflow-wrap: anywhere; }
.mini-main small { font-size: 9.5px; color: var(--muted); overflow-wrap: anywhere; }
.mini-stats { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 4px; flex: 0 0 auto; }
.bar-list { display: flex; flex-direction: column; gap: 8px; }
.bar-row { display: grid; grid-template-columns: 96px minmax(0, 1fr) 36px; align-items: center; gap: 8px; font-size: 11px; }
.bar-label { color: var(--ink-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bar-track { height: 6px; border-radius: 999px; background: var(--panel-3); overflow: hidden; }
.bar-fill { display: block; height: 100%; border-radius: 999px; background: var(--tone, var(--muted)); opacity: .9; }
.bar-value { font-family: var(--mono); font-size: 10px; color: var(--muted); text-align: right; }
.legend-row { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin: 8px 0 2px; font-family: var(--mono); font-size: 9px; color: var(--muted); }
.legend-row span { display: inline-flex; align-items: center; gap: 5px; }
.kv-grid { display: flex; flex-direction: column; }
.kv-row { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; padding: 6px 0; border-bottom: 1px dashed var(--line-soft); font-size: 11.5px; }
.kv-row:last-child { border-bottom: 0; }
.kv-row span { color: var(--muted); }
.kv-row code { font-family: var(--mono); font-size: 10.5px; color: var(--ink-2); text-align: right; overflow-wrap: anywhere; }
.kv-grid.compact .kv-row { padding: 5px 0; }
.scope-list { margin: 10px 0 0; padding-left: 16px; display: flex; flex-direction: column; gap: 7px; font-size: 11.5px; line-height: 1.55; color: var(--ink-2); }
.scope-list li::marker { color: var(--accent); }
.scope-list strong { color: var(--ink); }
.side-scope { font-size: 10.5px; gap: 6px; margin-top: 0; }
.treemap { display: flex; flex-direction: column; gap: 5px; height: 310px; margin: 8px 0 4px; }
.treemap-row { display: flex; gap: 5px; min-height: 0; }
.tile { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; min-width: 0; padding: 8px 9px; border: 0; border-radius: 8px; text-align: left; color: #190e0b; overflow: hidden; transition: filter .15s ease; }
.tile:hover { filter: brightness(1.07); }
.tile.ratio-amber { background: linear-gradient(155deg, var(--tile-amber-a), var(--tile-amber-b)); }
.tile.ratio-copper { background: linear-gradient(155deg, var(--tile-copper-a), var(--tile-copper-b)); }
.tile.ratio-ruby { background: linear-gradient(155deg, var(--tile-ruby-a), var(--tile-ruby-b)); }
.tile-title { max-width: 100%; font-size: 10.5px; font-weight: 700; line-height: 1.25; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tile-sub, .tile-meta { max-width: 100%; font-family: var(--mono); font-size: 8.5px; line-height: 1.3; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tile-sub { opacity: .72; }
.tile-meta { opacity: .85; }
.scatter { display: block; width: 100%; height: auto; margin: 6px 0; }
.scatter-axis { stroke: var(--line); stroke-width: 1; }
.scatter-grid { stroke: var(--line-soft); stroke-width: 1; stroke-dasharray: 3 5; }
.scatter-label, .scatter-tick { fill: var(--muted); font-family: var(--mono); font-size: 9px; }
.scatter-tick { font-size: 8.5px; }
.scatter-dot { fill: var(--copper); fill-opacity: .86; stroke: var(--panel); stroke-width: 1.2; cursor: pointer; }
.scatter-dot.is-abstract { fill: var(--panel); stroke: var(--cyan); stroke-width: 2; fill-opacity: 1; }
.scatter-dot:hover, .scatter-dot:focus-visible { fill: var(--accent); stroke: var(--ink); outline: none; }
.principle-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 10px; margin: 14px 0 2px; }
.principle-tile { display: flex; flex-direction: column; gap: 5px; min-height: 152px; padding: 12px 13px; border: 1px solid var(--line-soft); border-top: 2px solid var(--tone, var(--line)); border-radius: 12px; background: linear-gradient(180deg, var(--panel-2), var(--panel)); }
.principle-tile.is-unimplemented { opacity: .6; border-top-style: dashed; }
.principle-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.principle-letter { font-family: var(--serif); font-size: 24px; line-height: 1; color: var(--tone, var(--muted)); }
.principle-tile h3 { margin: 2px 0 0; font-size: 12px; color: var(--ink); }
.principle-focus { margin: 0; font-size: 10.5px; color: var(--muted); }
.principle-value { margin-top: 3px; font-family: var(--serif); font-size: 25px; line-height: 1; color: var(--ink); }
.principle-value small { margin-left: 6px; font-family: var(--mono); font-size: 9px; color: var(--muted); }
.principle-detail { margin: auto 0 0; font-size: 10px; line-height: 1.5; color: var(--muted); }
.cycle-path { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 2px; }
.path-chip { padding: 2px 6px; border-radius: 6px; border: 1px solid var(--line-soft); background: var(--panel-3); font-family: var(--mono); font-size: 9.5px; color: var(--ink-2); }
.cycle-locations { display: flex; flex-wrap: wrap; gap: 8px; font-family: var(--mono); font-size: 9.5px; color: var(--muted); }
.coverage-bar { margin: 2px 0 6px; }
.coverage-track { height: 10px; border-radius: 999px; background: var(--panel-3); overflow: hidden; }
.coverage-track span { display: block; height: 100%; border-radius: 999px; background: linear-gradient(90deg, var(--lime), var(--cyan)); }
.coverage-legend { display: flex; flex-wrap: wrap; gap: 14px; margin-top: 8px; font-family: var(--mono); font-size: 9.5px; color: var(--muted); }
.coverage-legend span { display: inline-flex; align-items: center; gap: 5px; }
.stat-row { margin: 10px 0 4px; }
.path-list { list-style: none; margin: 6px 0 10px; padding: 0; max-height: 250px; overflow: auto; border: 1px solid var(--line-soft); border-radius: 8px; background: var(--panel); }
.path-list li { padding: 5px 8px; border-bottom: 1px dashed var(--line-soft); font-size: 9.5px; color: var(--ink-2); overflow-wrap: anywhere; }
.path-list li:last-child { border-bottom: 0; }
.details-block { margin-top: 8px; }
.details-block summary { padding: 6px 0; cursor: pointer; font-family: var(--mono); font-size: 10px; color: var(--ink-2); }
.details-block summary:hover { color: var(--accent); }
.table-scroll { overflow-x: auto; }
.table-head, .table-row { display: grid; grid-template-columns: minmax(220px, 1fr) 112px 68px 68px 86px 68px; align-items: center; gap: 8px; min-width: 720px; padding: 8px 10px; }
.table-head { border-bottom: 1px solid var(--line); font-family: var(--mono); font-size: 9px; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); }
.table-row { width: 100%; border: 0; border-bottom: 1px dashed var(--line-soft); background: transparent; text-align: left; color: var(--ink); }
.table-row:hover { background: var(--panel-2); }
.tr-name { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.tr-name strong { font-size: 12px; font-weight: 600; overflow-wrap: anywhere; }
.tr-name small { font-size: 9.5px; color: var(--muted); overflow-wrap: anywhere; }
.tr-num { font-family: var(--mono); font-size: 10.5px; color: var(--ink-2); text-align: right; }
.tr-cell { font-size: 10.5px; color: var(--muted); }
.sarif-rules, .sarif-results { display: flex; flex-direction: column; }
.sarif-rule-row { display: grid; grid-template-columns: minmax(95px, .9fr) minmax(90px, .8fr) 76px minmax(120px, 1.3fr); align-items: center; gap: 8px; padding: 8px 0; border-bottom: 1px dashed var(--line-soft); font-size: 11px; }
.sarif-rule-row code { color: var(--accent); font-family: var(--mono); font-size: 10px; overflow-wrap: anywhere; }
.sarif-rule-head { font-family: var(--mono); font-size: 8.5px; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); }
.rule-desc { color: var(--ink-2); font-size: 10.5px; line-height: 1.45; }
.sarif-results { gap: 6px; }
.sarif-result-row { display: grid; grid-template-columns: auto auto minmax(0, 1fr); align-items: center; gap: 4px 7px; width: 100%; padding: 8px 10px; border: 1px solid var(--line-soft); border-radius: 8px; background: var(--panel-2); text-align: left; color: var(--ink); }
.sarif-result-row:hover { border-color: color-mix(in srgb, var(--accent) 45%, var(--line)); background: var(--panel-3); }
.sarif-result-row code { font-family: var(--mono); font-size: 10px; color: var(--accent); overflow-wrap: anywhere; }
.result-loc { font-size: 9.5px; color: var(--muted); overflow-wrap: anywhere; }
.result-msg { grid-column: 1 / -1; font-size: 11px; line-height: 1.5; color: var(--ink-2); overflow-wrap: anywhere; }
.json-view { margin: 0; padding: 12px; max-height: 520px; overflow: auto; border: 1px solid var(--line-soft); border-radius: 10px; background: var(--code-bg); color: var(--ink-2); font-family: var(--mono); font-size: 10px; line-height: 1.55; white-space: pre; tab-size: 2; }
`;
