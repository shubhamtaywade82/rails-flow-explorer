export const SHELL_CSS = `
:root, [data-theme="noir"] {
  --serif: "Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif;
  --sans: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  --mono: ui-monospace, "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace;
  --chrome-h: 114px;
  color-scheme: dark;
  --bg: #09070c;
  --bg-art: radial-gradient(1100px 520px at 72% -12%, rgba(255, 107, 94, .12), transparent 62%), radial-gradient(900px 520px at 0% 105%, rgba(255, 154, 82, .06), transparent 58%);
  --chrome: rgba(13, 10, 16, .94);
  --panel: #121017;
  --panel-2: #17131c;
  --panel-3: #201a27;
  --line: #302738;
  --line-soft: #241c2b;
  --ink: #f5eff7;
  --ink-2: #d8ccdb;
  --muted: #9f92a8;
  --faint: #7a6e83;
  --accent: #ff7461;
  --accent-2: #ff9a52;
  --accent-ink: #1a0c0a;
  --err: #ff5f6d;
  --warn: #ffc35a;
  --ok: #82e082;
  --info: #57baff;
  --violet: #a78bfa;
  --cyan: #55d2e2;
  --lime: #a9e25e;
  --gold: #ffc857;
  --amber: #ffb547;
  --copper: #ff8f62;
  --iris: #b5a0ff;
  --magenta: #f57fd7;
  --ruby: #ff5f81;
  --code-bg: #0b080e;
  --shadow: 0 20px 55px rgba(0, 0, 0, .38);
  --tile-amber-a: #f6c453;
  --tile-amber-b: #e5a12c;
  --tile-copper-a: #ffa15c;
  --tile-copper-b: #e57139;
  --tile-ruby-a: #ff7a84;
  --tile-ruby-b: #d84862;
}
[data-theme="parchment"] {
  color-scheme: light;
  --bg: #f2ecdf;
  --bg-art: radial-gradient(1100px 520px at 72% -12%, rgba(200, 75, 49, .10), transparent 62%), radial-gradient(900px 520px at 0% 105%, rgba(217, 121, 47, .08), transparent 58%);
  --chrome: rgba(248, 243, 233, .95);
  --panel: #fbf8f1;
  --panel-2: #f5efe3;
  --panel-3: #ebe2d1;
  --line: #d3c6b2;
  --line-soft: #e4dac9;
  --ink: #2b2119;
  --ink-2: #493a2e;
  --muted: #76665a;
  --faint: #928275;
  --accent: #c84b31;
  --accent-2: #d9792f;
  --accent-ink: #fff8f1;
  --err: #c5303f;
  --warn: #a6600c;
  --ok: #357f43;
  --info: #2b6fb0;
  --violet: #7250c4;
  --cyan: #147d8b;
  --lime: #4f7d20;
  --gold: #9d700d;
  --amber: #a96b0d;
  --copper: #b65529;
  --iris: #684cc0;
  --magenta: #a23d8a;
  --ruby: #bd2750;
  --code-bg: #f7f2e8;
  --shadow: 0 16px 40px rgba(76, 52, 26, .12);
}
[data-theme="carbon"] {
  color-scheme: dark;
  --bg: #0c1116;
  --bg-art: radial-gradient(1100px 520px at 72% -12%, rgba(85, 210, 226, .11), transparent 62%), radial-gradient(900px 520px at 0% 105%, rgba(130, 224, 130, .05), transparent 58%);
  --chrome: rgba(13, 19, 25, .95);
  --panel: #121920;
  --panel-2: #17212a;
  --panel-3: #1e2b36;
  --line: #2a3b49;
  --line-soft: #20303c;
  --ink: #edf5fa;
  --ink-2: #cbdbe6;
  --muted: #8fa4b5;
  --faint: #6c8192;
  --accent: #55d2e2;
  --accent-2: #82e082;
  --accent-ink: #06181c;
  --err: #ff7187;
  --warn: #ffd166;
  --ok: #82e082;
  --info: #6bbcff;
  --cyan: #55d2e2;
  --lime: #a9e25e;
  --gold: #ffd166;
  --amber: #ffc04d;
  --copper: #ffa06b;
  --iris: #a7b8ff;
  --magenta: #f08cd8;
  --ruby: #ff6f91;
  --violet: #a7b8ff;
  --code-bg: #0a1218;
  --shadow: 0 20px 55px rgba(0, 0, 0, .42);
  --tile-amber-a: #f6c453;
  --tile-amber-b: #e5a12c;
  --tile-copper-a: #ffa15c;
  --tile-copper-b: #e57139;
  --tile-ruby-a: #ff7a84;
  --tile-ruby-b: #d84862;
}
*, *::before, *::after { box-sizing: border-box; }
html { scroll-behavior: smooth; }
body {
  margin: 0;
  color: var(--ink);
  font-family: var(--sans);
  font-size: 13px;
  line-height: 1.5;
  background-color: var(--bg);
  background-image: var(--bg-art);
  background-attachment: fixed;
  -webkit-font-smoothing: antialiased;
}
[hidden] { display: none !important; }
button, input, select { font: inherit; color: inherit; }
button { cursor: pointer; }
a { color: var(--accent); }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
::selection { background: color-mix(in srgb, var(--accent) 35%, transparent); }
.dot { display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: var(--tone, var(--muted)); flex: 0 0 auto; }
.dot.is-ok { background: var(--ok); }
.dot.tone-amber { background: var(--amber); }
.dot.tone-copper { background: var(--copper); }
.dot.tone-ruby { background: var(--ruby); }
.dot.is-hollow { background: transparent; border: 2px solid var(--cyan); }
.tone-error, .tone-ruby { --tone: var(--err); }
.tone-ruby { --tone: var(--ruby); }
.tone-warning { --tone: var(--warn); }
.tone-gold, .tone-amber { --tone: var(--gold); }
.tone-amber { --tone: var(--amber); }
.tone-copper { --tone: var(--copper); }
.tone-cyan { --tone: var(--cyan); }
.tone-iris { --tone: var(--iris); }
.tone-lime { --tone: var(--lime); }
.tone-magenta { --tone: var(--magenta); }
.tone-info { --tone: var(--info); }
.tone-ok { --tone: var(--ok); }
.tone-neutral { --tone: var(--muted); }
.pill {
  display: inline-flex; align-items: center; gap: 5px; max-width: 100%;
  padding: 3px 8px; border-radius: 999px; border: 1px solid color-mix(in srgb, var(--tone, var(--muted)) 34%, transparent);
  background: color-mix(in srgb, var(--tone, var(--muted)) 13%, transparent);
  color: var(--tone, var(--muted)); font-family: var(--mono); font-size: 9.5px;
  letter-spacing: .055em; text-transform: uppercase; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.mono { font-family: var(--mono); }
.btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  padding: 8px 12px; border-radius: 9px; border: 1px solid var(--line);
  background: var(--panel-2); color: var(--ink-2); font-size: 12px; font-weight: 600;
  transition: background .15s ease, border-color .15s ease, transform .15s ease;
}
.btn:hover { background: var(--panel-3); border-color: var(--muted); }
.btn-accent { border-color: transparent; background: linear-gradient(135deg, var(--accent), var(--accent-2)); color: var(--accent-ink); font-weight: 700; }
.btn-accent:hover { filter: brightness(1.06); border-color: transparent; }
.btn-quiet { background: transparent; }
.btn-block { width: 100%; }
.icon-btn { width: 28px; height: 28px; border-radius: 50%; border: 1px solid var(--line); background: var(--panel-2); color: var(--muted); display: grid; place-items: center; font-size: 16px; line-height: 1; }
.icon-btn:hover { color: var(--ink); border-color: var(--accent); }
.chrome { position: sticky; top: 0; z-index: 30; background: var(--chrome); backdrop-filter: blur(16px); border-bottom: 1px solid var(--line-soft); }
.topbar { height: 60px; display: flex; align-items: center; gap: 18px; padding: 0 20px; border-bottom: 1px solid var(--line-soft); }
.brand { display: flex; align-items: center; gap: 10px; flex: 0 0 auto; }
.brand-mark { width: 32px; height: 32px; display: grid; place-items: center; background: linear-gradient(135deg, var(--accent), var(--accent-2)); clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%); }
.brand-mark i { width: 9px; height: 9px; background: var(--accent-ink); clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%); opacity: .8; }
.brand-text { display: flex; flex-direction: column; line-height: 1.1; }
.brand-name { font-family: var(--serif); font-size: 21px; letter-spacing: .01em; color: var(--ink); }
.brand-name em { color: var(--accent); font-style: italic; }
.brand-sub { margin-top: 3px; font-family: var(--mono); font-size: 8.5px; letter-spacing: .16em; color: var(--muted); }
.top-chips { display: flex; align-items: center; gap: 8px; min-width: 0; flex-wrap: wrap; }
.top-chip { display: inline-flex; align-items: center; gap: 7px; height: 30px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--line-soft); background: var(--panel-2); max-width: 240px; overflow: hidden; }
.top-chip small { font-family: var(--mono); font-size: 8.5px; letter-spacing: .12em; color: var(--muted); }
.top-chip strong, .top-chip code { font-family: var(--mono); font-size: 11px; color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.gate-pill { display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 11px; border-radius: 999px; font-family: var(--mono); font-size: 10.5px; font-weight: 700; letter-spacing: .06em; border: 1px solid; white-space: nowrap; }
.gate-pill.is-failed { color: var(--err); border-color: color-mix(in srgb, var(--err) 45%, transparent); background: color-mix(in srgb, var(--err) 11%, transparent); }
.gate-pill.is-failed .dot { background: var(--err); box-shadow: 0 0 10px color-mix(in srgb, var(--err) 70%, transparent); }
.gate-pill.is-passed { color: var(--ok); border-color: color-mix(in srgb, var(--ok) 45%, transparent); background: color-mix(in srgb, var(--ok) 11%, transparent); }
.gate-pill.is-passed .dot { background: var(--ok); }
.top-actions { margin-left: auto; display: flex; align-items: center; gap: 10px; flex: 0 0 auto; }
.theme-switch { display: inline-flex; padding: 3px; border-radius: 9px; border: 1px solid var(--line-soft); background: var(--panel-2); gap: 2px; }
.theme-switch button { border: 0; background: transparent; color: var(--muted); font-family: var(--mono); font-size: 9.5px; padding: 4px 8px; border-radius: 6px; }
.theme-switch button.is-on { background: var(--panel-3); color: var(--ink); }
.tabbar { min-height: 54px; display: flex; align-items: center; gap: 14px; padding: 8px 20px; }
.search-box { position: relative; display: flex; align-items: center; gap: 7px; width: 286px; flex: 0 0 286px; height: 34px; padding: 0 9px; border-radius: 9px; border: 1px solid var(--line-soft); background: var(--panel-2); }
.search-box:focus-within { border-color: color-mix(in srgb, var(--accent) 60%, var(--line)); box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 12%, transparent); }
.search-icon { color: var(--muted); font-size: 17px; line-height: 1; }
.search-box input { flex: 1; min-width: 0; border: 0; background: transparent; outline: none; font-size: 12px; color: var(--ink); }
.search-box input::placeholder { color: var(--faint); }
.search-box kbd { font-family: var(--mono); font-size: 9px; color: var(--muted); border: 1px solid var(--line); background: var(--panel); border-radius: 4px; padding: 2px 4px; }
.tabs { display: flex; align-items: center; gap: 4px; overflow-x: auto; scrollbar-width: none; padding: 2px; min-width: 0; }
.tabs::-webkit-scrollbar { display: none; }
.tab { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 9px; border: 0; border-radius: 8px; background: transparent; color: var(--muted); font-size: 12px; white-space: nowrap; flex: 0 0 auto; }
.tab:hover { color: var(--ink); background: var(--panel-2); }
.tab.is-active { background: linear-gradient(135deg, var(--accent), var(--accent-2)); color: var(--accent-ink); font-weight: 700; box-shadow: 0 6px 18px color-mix(in srgb, var(--accent) 24%, transparent); }
.tab.is-active .dot { background: rgba(255, 255, 255, .82); }
.tab-count { font-family: var(--mono); font-size: 9.5px; padding: 1px 5px; border-radius: 5px; background: color-mix(in srgb, var(--ink) 8%, transparent); color: inherit; }
.tab.is-active .tab-count { background: color-mix(in srgb, var(--accent-ink) 16%, transparent); }
.workspace { display: grid; grid-template-columns: 250px minmax(0, 1fr) 336px; align-items: start; }
.sidebar, .inspector { position: sticky; top: var(--chrome-h, 114px); height: calc(100vh - var(--chrome-h, 114px)); overflow-y: auto; scrollbar-width: thin; scrollbar-color: var(--line) transparent; }
.sidebar { padding: 16px 14px 30px; border-right: 1px solid var(--line-soft); background: color-mix(in srgb, var(--panel) 42%, var(--bg)); }
.side-section { margin-bottom: 20px; }
.side-heading { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; padding: 0 2px; font-family: var(--mono); font-size: 9.5px; letter-spacing: .14em; text-transform: uppercase; color: var(--muted); }
.side-heading .meta { font-size: 8.5px; letter-spacing: .08em; color: var(--faint); }
.side-card { border: 1px solid var(--line-soft); border-radius: 12px; background: var(--panel); padding: 11px 12px; }
.side-status { display: flex; flex-direction: column; gap: 6px; margin-bottom: 10px; }
.side-status .pill { align-self: flex-start; }
.side-status .meta { font-family: var(--mono); font-size: 9.5px; color: var(--muted); }
.analyzer-list { display: flex; flex-direction: column; }
.analyzer-row { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 9px; width: 100%; padding: 8px 3px; border: 0; border-bottom: 1px dashed var(--line-soft); background: transparent; text-align: left; }
.analyzer-row:hover { background: color-mix(in srgb, var(--panel-2) 70%, transparent); }
.analyzer-row .dot { background: var(--tone); }
.analyzer-copy { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.analyzer-copy code { font-family: var(--mono); font-size: 10.5px; color: var(--tone); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.analyzer-copy small { font-size: 9.5px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.analyzer-count { font-family: var(--mono); font-size: 10px; color: var(--muted); }
.side-scope { margin-top: 0; margin-bottom: 12px; }
.main { min-width: 0; padding: 22px 24px 54px; }
.footerbar { display: flex; justify-content: space-between; align-items: center; gap: 14px; flex-wrap: wrap; padding: 10px 20px; border-top: 1px solid var(--line-soft); background: var(--chrome); font-family: var(--mono); font-size: 9.5px; color: var(--muted); }
.footer-left { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.footer-left strong { color: var(--ink-2); letter-spacing: .14em; font-size: 9px; }
.footerbar code { color: var(--ink-2); }
`;
