#!/usr/bin/env node
// Local parity check, v2: ripgrep with the pinned tool arguments versus the base oracle, plus the effective ignore evidence.
// Local binaries only. No MCP server, no upstream call. Read-only on the checkout.
// Shows (1) the 78 call windows and truncation equal the oracle; (2) every ignore source that can hide a .rb file, with hashes
// and active rules; (3) rg --files equals the tracked, tool-visible .rb set in both directions; (4) git check-ignore --no-index
// finds no tracked visible file under an ignore rule; (5) rg --debug records no .rb under app/ or lib/ as ignored.
// Usage: node rg-parity-real.mjs <checkout> <base-sha> <call-matrix-real.json> <out.json>
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname, resolve } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { toolExcluded } from './real-lib.mjs';
import { planProblems } from './real-plan.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const [checkout, base, matrixPath, outPath] = process.argv.slice(2);
const matrix = JSON.parse(readFileSync(matrixPath, 'utf8'));
const groundTruth = JSON.parse(readFileSync(join(HERE, 'real-ground-truth.json'), 'utf8'));
const CAP = 200;
const FETCH = CAP + 1;                                          // search_code.rb: fetch_limit = line_cap + 1
const MAX_FILESIZE = 5000000;                                   // configuration.rb @max_file_size
const EXCLUDED = ['node_modules', 'tmp', 'log', 'vendor', '.git', 'doc', 'docs'];   // configuration.rb @excluded_paths
const TEST_DIRS = ['test/', 'spec/', 'features/'];              // search_code.rb TEST_DIRS
const ROOTS = ['app', 'lib'];
// ai_context_paths: owned_dir/ for each tool, plus .ai-context.json (install/ai_tool.rb; search_code.rb 316-319).
const AI_CONTEXT = ['.claude/', '.cursor/', '.codex/', '.ai-context.json', '.mcp.json', '.vscode/mcp.json', '.github/mcp.json', 'opencode.json', '.codex/config.toml'];

const sha = (data) => createHash('sha256').update(data).digest('hex');
const activeRules = (text) => text.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
const git = (args, input) => execFileSync('git', ['-C', checkout, ...args], { encoding: 'utf8', input, maxBuffer: 256 * 1024 * 1024 });

const rgFilters = () => {
  const args = ['--no-config', '--path-separator', '/', '--max-filesize', String(MAX_FILESIZE)];
  for (const p of [...EXCLUDED, ...AI_CONTEXT]) args.push(`--glob=!${p}`);
  for (const d of TEST_DIRS) args.push(`--glob=!${d}`);
  args.push('--type-add', 'custom:*.rb', '--type', 'custom');
  return args;
};
const rgArgs = (call) => {
  const args = ['--no-config', '--no-heading', '--with-filename', '--line-number', '--sort=path', '--path-separator', '/', '--crlf', '--max-count', String(FETCH), '--max-filesize', String(MAX_FILESIZE)];
  for (const p of EXCLUDED) args.push(`--glob=!${p}`);
  for (const p of AI_CONTEXT) args.push(`--glob=!${p}`);
  for (const d of TEST_DIRS) args.push(`--glob=!${d}`);
  args.push('--type-add', 'custom:*.rb', '--type', 'custom');
  args.push('--', call.arguments.pattern, call.arguments.path);
  return args;
};
const rgRows = (call) => {
  let out;
  try {
    out = execFileSync('rg', rgArgs(call), { cwd: checkout, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  } catch (err) {
    if (err.status === 1) return [];
    throw err;
  }
  return out.split('\n').filter(Boolean).map((l) => {
    const i = l.indexOf(':');
    const j = l.indexOf(':', i + 1);
    return { path: l.slice(0, i), line: Number(l.slice(i + 1, j)) };
  });
};
const gitRows = (call) => {
  let out;
  try {
    out = git(['grep', '-n', '-i', '-F', '-e', call.token, base, '--', call.arguments.path]);
  } catch (err) {
    if (err.status === 1) return [];
    throw err;
  }
  return out.split('\n').filter(Boolean).map((l) => {
    const rest = l.slice(base.length + 1);
    const i = rest.indexOf(':');
    const j = rest.indexOf(':', i + 1);
    return { path: rest.slice(0, i), line: Number(rest.slice(i + 1, j)) };
  }).filter((r) => r.path.endsWith('.rb') && !toolExcluded(r.path)).sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.line - b.line));
};
const key = (r) => `${r.path}:${r.line}`;

// (1) Window, full set and truncation, per call.
const results = matrix.calls.map((call) => {
  const rg = rgRows(call);
  const oracleRows = gitRows(call);
  const rgWindow = rg.slice(0, CAP);
  const oracleWindow = oracleRows.slice(0, CAP);
  return {
    name: call.name,
    token: call.token,
    root: call.arguments.path,
    rg_visible_rows: rg.length,
    oracle_visible_rows: oracleRows.length,
    full_set_equal: rg.length === oracleRows.length && rg.every((r, i) => key(r) === key(oracleRows[i])),
    window_equal: rgWindow.length === oracleWindow.length && rgWindow.every((r, i) => key(r) === key(oracleWindow[i])),
    truncation_equal: (rg.length > CAP) === (oracleRows.length > CAP),
  };
});

// (2) Ignore sources. Every source that can hide a .rb file from rg, with its hash and its active rules.
function ignoreSources() {
  const tracked = git(['ls-tree', '-r', '--name-only', base]).split('\n').filter((p) => /(^|\/)\.gitignore$/.test(p));
  const gitignores = tracked.map((path) => {
    const text = git(['show', `${base}:${path}`]);
    return { path, sha256: sha(text), active_rule_count: activeRules(text).length, active_rules: activeRules(text) };
  });
  const info = join(checkout, '.git', 'info', 'exclude');
  const infoText = existsSync(info) ? readFileSync(info, 'utf8') : '';
  const xdg = join(process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'), 'git', 'ignore');
  const coreExcludes = (() => { try { return git(['config', '--show-origin', '--get-all', 'core.excludesFile']).trim(); } catch { return ''; } })();
  const parentDirs = [];
  for (let d = resolve(checkout); d !== '/'; d = dirname(d)) parentDirs.push(dirname(d));
  const rgIgnoreFiles = [checkout, ...parentDirs].flatMap((d) => ['.ignore', '.rgignore'].map((f) => join(d, f))).filter(existsSync);
  return {
    core_excludesfile: coreExcludes || 'unset',
    xdg_global_ignore: { path: xdg, exists: existsSync(xdg), sha256: existsSync(xdg) ? sha(readFileSync(xdg)) : null },
    info_exclude: { exists: existsSync(info), sha256: existsSync(info) ? sha(infoText) : null, active_rules: activeRules(infoText) },
    tracked_gitignore_files: gitignores,
    rg_ignore_files_in_checkout_or_parents: rgIgnoreFiles,
    gitignore_files_under_app_or_lib: git(['ls-tree', '-r', '--name-only', base, '--', ...ROOTS]).split('\n').filter((p) => /(^|\/)\.gitignore$/.test(p)),
  };
}

// (3) rg --files against the tracked, tool-visible .rb set at base. Both directions must be empty.
function filesEvidence() {
  const rgFiles = execFileSync('rg', ['--files', ...rgFilters(), '--', ...ROOTS], { cwd: checkout, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }).split('\n').filter(Boolean);
  const tracked = git(['ls-tree', '-r', '--name-only', base, '--', ...ROOTS]).split('\n').filter((p) => p.endsWith('.rb') && !toolExcluded(p));
  const rgSet = new Set(rgFiles);
  const trackedSet = new Set(tracked);
  const onlyInRg = rgFiles.filter((p) => !trackedSet.has(p));
  const onlyInTracked = tracked.filter((p) => !rgSet.has(p));
  return { rg_files: rgFiles.length, tracked_visible: tracked.length, only_in_rg: onlyInRg, only_in_tracked: onlyInTracked, equal: onlyInRg.length === 0 && onlyInTracked.length === 0, tracked };
}

// (4) git check-ignore --no-index on every tracked visible file: any match means an ignore rule covers a tracked file.
function trackedIgnored(tracked) {
  try {
    return git(['check-ignore', '--no-index', '--stdin'], `${tracked.join('\n')}\n`).split('\n').filter(Boolean);
  } catch (err) {
    if (err.status === 1) return [];
    throw err;
  }
}

// (5) rg --debug: .rb files under app/ or lib/ that rg reports as ignored. The expected count is zero.
function debugEvidence() {
  const r = spawnSync('rg', ['--debug', '--files', ...rgFilters(), '--', ...ROOTS], { cwd: checkout, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  const lines = r.stderr.split('\n').filter((l) => /ignoring (app|lib)\/\S+\.rb:/.test(l));
  const reasons = {};
  for (const l of lines) {
    const reason = l.match(/ignoring (?:app|lib)\/\S+\.rb: (.*)$/)[1].slice(0, 60);
    reasons[reason] = (reasons[reason] ?? 0) + 1;
  }
  return { rb_under_scope_ignored: lines.length, reasons, exit_status: r.status };
}

const rgVersion = execFileSync('rg', ['--version'], { encoding: 'utf8' }).split('\n')[0];
const ignore = ignoreSources();
const files = filesEvidence();
const ignoredTracked = trackedIgnored(files.tracked);
const debug = debugEvidence();
const planOk = planProblems({ matrix, groundTruth }).length === 0;
const summary = {
  calls: results.length,
  full_set_equal_calls: results.filter((r) => r.full_set_equal).length,
  window_equal_calls: results.filter((r) => r.window_equal).length,
  truncation_equal_calls: results.filter((r) => r.truncation_equal).length,
  rg_files_equal_tracked_visible: files.equal,
  tracked_visible_ignored_by_rules: ignoredTracked.length,
  rb_under_scope_ignored_in_debug: debug.rb_under_scope_ignored,
  plan_matches_ground_truth: planOk,
};
const allEqual = results.every((r) => r.full_set_equal && r.window_equal && r.truncation_equal)
  && files.equal && ignoredTracked.length === 0 && debug.rb_under_scope_ignored === 0 && planOk;
const out = {
  schema: 'rg-parity-real-v2',
  checkout,
  base_sha: base,
  rg_version: rgVersion,
  pinned_args_template: 'rg --no-config --no-heading --with-filename --line-number --sort=path --path-separator / --crlf --max-count 201 --max-filesize 5000000 --glob=!<excluded> --glob=!<ai-context> --glob=!test/ --glob=!spec/ --glob=!features/ --type-add custom:*.rb --type custom -- <pattern> <root>',
  ignore_sources: ignore,
  files_set: { rg_files: files.rg_files, tracked_visible: files.tracked_visible, only_in_rg: files.only_in_rg, only_in_tracked: files.only_in_tracked, equal: files.equal },
  tracked_visible_matched_by_ignore_rules: ignoredTracked,
  rg_debug: debug,
  summary: { ...summary, all_equal: allEqual },
  results,
};
writeFileSync(outPath, `${JSON.stringify(out, null, 2)}\n`);
console.log(JSON.stringify({ rg: rgVersion, summary: out.summary }, null, 2));
process.exitCode = allEqual ? 0 : 2;
