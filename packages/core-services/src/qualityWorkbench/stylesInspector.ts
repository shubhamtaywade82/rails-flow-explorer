export const INSPECTOR_CSS = `
.inspector { padding: 18px 17px 30px; border-left: 1px solid var(--line-soft); background: color-mix(in srgb, var(--panel) 42%, var(--bg)); }
.inspector-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 62vh; padding: 24px 12px; text-align: center; }
.inspector-glyph { display: grid; place-items: center; width: 54px; height: 54px; margin-bottom: 16px; border: 1px dashed var(--line); border-radius: 14px; color: var(--accent); font-size: 25px; background: color-mix(in srgb, var(--panel-2) 70%, transparent); }
.inspector-empty h2 { margin: 0 0 8px; font-family: var(--serif); font-size: 22px; font-weight: 500; color: var(--ink-2); }
.inspector-empty p { margin: 0; max-width: 240px; font-size: 11.5px; line-height: 1.65; color: var(--muted); }
.inspector-hint { margin-top: 12px !important; font-size: 10px !important; color: var(--faint) !important; }
.inspector-body { animation: viewIn .2s ease both; }
.inspector-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.inspector-subtitle { margin: 0 0 10px; font-size: 11.5px; line-height: 1.55; color: var(--muted); overflow-wrap: anywhere; }
#inspector-title { margin: 8px 0 5px; font-family: var(--serif); font-size: 21px; font-weight: 500; line-height: 1.2; color: var(--ink); overflow-wrap: anywhere; }
.inspector-tabs { display: flex; gap: 3px; margin: 14px 0 12px; border-bottom: 1px solid var(--line-soft); }
.insp-tab { padding: 7px 9px; border: 0; border-bottom: 2px solid transparent; background: transparent; color: var(--muted); font-size: 11px; }
.insp-tab:hover { color: var(--ink); }
.insp-tab.is-on { color: var(--ink); border-bottom-color: var(--accent); }
.inspector-pane { font-size: 12px; }
.inspector-summary { margin: 0 0 12px; font-size: 12px; line-height: 1.6; color: var(--ink-2); overflow-wrap: anywhere; }
#inspector-location { margin-bottom: 10px; }
#inspector-location .kv-row { padding: 7px 0; }
#inspector-metrics { margin: 4px 0 8px; }
.evidence-list { list-style: none; margin: 0 0 10px; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.evidence-list li { padding: 8px 9px; border: 1px solid var(--line-soft); border-radius: 8px; background: var(--panel-2); font-family: var(--mono); font-size: 10px; line-height: 1.55; color: var(--ink-2); overflow-wrap: anywhere; }
#inspector-raw { max-height: 58vh; }
body.has-inspector .inspector { border-left-color: color-mix(in srgb, var(--accent) 30%, var(--line-soft)); }
.filter-field { min-width: 140px; }
.filter-bar .btn { height: 32px; }
@media (max-width: 1320px) {
  .workspace { grid-template-columns: 226px minmax(0, 1fr) 306px; }
  .main { padding: 20px 18px 46px; }
  .split-layout { grid-template-columns: minmax(0, 1.3fr) minmax(230px, .8fr); }
  .view[data-view="tests"] .split-layout, .view[data-view="sarif"] .split-layout { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 1160px) {
  .workspace { grid-template-columns: minmax(0, 1fr) 310px; }
  .sidebar { display: none; }
  .top-chip { max-width: 180px; }
  .theme-switch { display: none; }
}
@media (max-width: 920px) {
  :root { --chrome-h: 0px; }
  .chrome { position: static; }
  .topbar { height: auto; min-height: 58px; flex-wrap: wrap; padding: 9px 13px; gap: 8px; }
  .brand-name { font-size: 19px; }
  .top-actions { margin-left: 0; width: 100%; justify-content: flex-end; }
  .top-export { height: 28px; padding: 5px 10px; }
  .tabbar { flex-wrap: wrap; padding: 8px 13px 10px; gap: 8px; }
  .search-box { width: 100%; flex: 1 1 100%; }
  .tabs { width: 100%; padding-bottom: 3px; }
  .workspace { display: block; }
  .main { padding: 16px 13px 40px; }
  .inspector { position: fixed; top: 0; right: 0; z-index: 80; display: block; width: min(390px, 100vw); height: 100vh; padding: 16px 15px 28px; background: var(--panel); border-left: 1px solid var(--line); box-shadow: -20px 0 60px rgba(0, 0, 0, .48); transform: translateX(106%); transition: transform .2s ease; overflow-y: auto; }
  .inspector.is-open { transform: none; }
  .view-head { flex-direction: column; align-items: flex-start; }
  .gate-hero { grid-template-columns: 1fr; gap: 14px; padding: 16px; }
  .ring { width: 104px; }
  .gate-layout, .split-layout, .view[data-view="tests"] .split-layout, .view[data-view="sarif"] .split-layout { grid-template-columns: minmax(0, 1fr); }
  .metric-grid { grid-template-columns: repeat(auto-fit, minmax(132px, 1fr)); }
  .treemap { height: 260px; }
  .footerbar { padding: 10px 13px; }
  .panel-head { flex-wrap: wrap; }
  .filter-count { margin-left: 0; }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: .01ms !important; transition-duration: .01ms !important; scroll-behavior: auto !important; }
}
`;
