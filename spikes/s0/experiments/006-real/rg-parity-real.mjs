#!/usr/bin/env node
// Local parity check: ripgrep with the pinned tool's arguments versus the base oracle (git grep with the same visibility rules).
// Local binaries only. No MCP server, no upstream call. Read-only on the checkout.
// Usage: node rg-parity-real.mjs <checkout> <base-sha> <call-matrix-real.json> <out.json>
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

const [checkout, base, matrixPath, outPath] = process.argv.slice(2);
const matrix = JSON.parse(readFileSync(matrixPath, 'utf8'));
const CAP = 200;
const FETCH = CAP + 1;                                          // search_code.rb: fetch_limit = line_cap + 1
const MAX_FILESIZE = 5000000;                                   // configuration.rb @max_file_size
const EXCLUDED = ['node_modules', 'tmp', 'log', 'vendor', '.git', 'doc', 'docs'];   // configuration.rb @excluded_paths
const TEST_DIRS = ['test/', 'spec/', 'features/'];              // search_code.rb TEST_DIRS
// ai_context_paths: owned_dir/ for each tool, plus .ai-context.json (install/ai_tool.rb; search_code.rb 316-319).
// Every entry is hidden or not a Ruby file, so none can exclude a .rb file. The parity run confirms it.
const AI_CONTEXT = ['.claude/', '.cursor/', '.codex/', '.ai-context.json', '.mcp.json', '.vscode/mcp.json', '.github/mcp.json', 'opencode.json', '.codex/config.toml'];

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
// Visibility as the tool applies it to the committed tree: hidden paths, excluded names, test directories. No E-LEX scope rule.
const toolVisible = (path) => {
  const segs = path.split('/');
  if (segs.some((s) => s.startsWith('.') || EXCLUDED.includes(s))) return false;
  return !segs.slice(0, -1).some((s) => ['test', 'spec', 'features'].includes(s));
};
const gitRows = (call) => {
  let out;
  try {
    out = execFileSync('git', ['-C', checkout, 'grep', '-n', '-i', '-F', '-e', call.token, base, '--', call.arguments.path], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  } catch (err) {
    if (err.status === 1) return [];
    throw err;
  }
  return out.split('\n').filter(Boolean).map((l) => {
    const rest = l.slice(base.length + 1);
    const i = rest.indexOf(':');
    const j = rest.indexOf(':', i + 1);
    return { path: rest.slice(0, i), line: Number(rest.slice(i + 1, j)) };
  }).filter((r) => r.path.endsWith('.rb') && toolVisible(r.path)).sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.line - b.line));
};
const key = (r) => `${r.path}:${r.line}`;

const results = matrix.calls.map((call) => {
  const rg = rgRows(call);
  const git = gitRows(call);
  const rgWindow = rg.slice(0, CAP);
  const gitWindow = git.slice(0, CAP);
  const windowEqual = rgWindow.length === gitWindow.length && rgWindow.every((r, i) => key(r) === key(gitWindow[i]));
  const totalEqual = rg.length === git.length && rg.every((r, i) => key(r) === key(git[i]));
  return {
    name: call.name,
    token: call.token,
    root: call.arguments.path,
    rg_visible_rows: rg.length,
    oracle_visible_rows: git.length,
    rg_truncated: rg.length > CAP,
    oracle_truncated: git.length > CAP,
    full_set_equal: totalEqual,
    window_equal: windowEqual,
    truncation_equal: (rg.length > CAP) === (git.length > CAP),
  };
});

const rgVersion = execFileSync('rg', ['--version'], { encoding: 'utf8' }).split('\n')[0];
const gitGlobal = (() => { try { return execFileSync('git', ['config', '--show-origin', '--get-all', 'core.excludesFile'], { encoding: 'utf8' }).trim(); } catch { return ''; } })();
const xdgIgnore = join(process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'), 'git', 'ignore');
const infoExclude = join(checkout, '.git', 'info', 'exclude');
const out = {
  schema: 'rg-parity-real-v1',
  checkout,
  base_sha: base,
  rg_version: rgVersion,
  pinned_args_template: 'rg --no-config --no-heading --with-filename --line-number --sort=path --path-separator / --crlf --max-count 201 --max-filesize 5000000 --glob=!<excluded> --glob=!<ai-context> --glob=!test/ --glob=!spec/ --glob=!features/ --type-add custom:*.rb --type custom -- <pattern> <root>',
  ignore_configuration: {
    git_core_excludesfile: gitGlobal || 'unset',
    xdg_global_ignore_exists: existsSync(xdgIgnore),
    xdg_global_ignore_path: xdgIgnore,
    info_exclude_exists: existsSync(infoExclude),
  },
  calls: results.length,
  summary: {
    full_set_equal_calls: results.filter((r) => r.full_set_equal).length,
    window_equal_calls: results.filter((r) => r.window_equal).length,
    truncation_equal_calls: results.filter((r) => r.truncation_equal).length,
    all_equal: results.every((r) => r.full_set_equal && r.window_equal && r.truncation_equal),
  },
  results,
};
writeFileSync(outPath, `${JSON.stringify(out, null, 2)}\n`);
console.log(JSON.stringify({ rg: rgVersion, ignore: out.ignore_configuration, summary: out.summary }, null, 2));
