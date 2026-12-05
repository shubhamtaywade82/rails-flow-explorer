// E-SCOPE v2 oracle (protocol section 5). Expected results come from git at the fixture revision and the declared
// exclusions only. It never calls the upstream tool and does not read the gem's search code at run time.
// Usage: node oracle-scope.mjs --plan plan.json --fixture <worktree> --out ground-truth-scope-v2.yml
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const REVISION = '7529de07d3b89858c2378e1b77df860dcab4760c';
// Source: rails_ai_context configuration.rb `@max_search_results = 200`.
export const CAP = 200;
// Source: configuration.rb `@excluded_paths = %w[node_modules tmp log vendor .git doc docs]` (gitignore rules, any depth).
export const EXCLUDED_NAMES = ['node_modules', 'tmp', 'log', 'vendor', 'doc', 'docs'];
// Source: tools/search_code.rb `TEST_DIRS = %w[test/ spec/ features/]`, applied when exclude_tests is true (directories only).
export const TEST_DIR_NAMES = ['test', 'spec', 'features'];
// Source: configuration.rb `@sensitive_patterns` (lines 493-505). None matches a *.rb path; the guard checks that.
export const SENSITIVE_GLOBS = ['.env', '.env.*', '*.env', '.envrc', 'config/master.key', 'config/credentials.yml.enc',
  'config/credentials/*.yml.enc', 'config/database.yml', 'config/secrets*.yml', 'config/secrets*.yml.enc',
  'config/application.yml', 'config/settings.local.yml', 'config/settings/*.local.yml', 'config/cable.yml',
  'config/storage.yml', 'config/mongoid.yml', 'config/redis.yml', '*.pem', '*.key', '*.p8', '*.p12', '*.pfx',
  '*.jks', '*.keystore', '**/id_rsa', '**/id_ed25519', '**/id_ecdsa', '**/id_dsa', '.ssh/*', '.aws/credentials',
  '.aws/config', '.netrc', '.pgpass', '.my.cnf', '.npmrc', '.yarnrc', '.bundle/config'];
const globToRegex = (glob) => new RegExp(`^${glob.split('**/').map((part) => part.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*')).join('(?:.*/)?')}$`);
const SENSITIVE_RES = SENSITIVE_GLOBS.map(globToRegex);
const isSensitive = (path) => SENSITIVE_RES.some((re) => re.test(path) || re.test(path.split('/').pop()));

const git = (root, args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

// Assumes an exit status of 1 means "no matches" (git grep and ls-files filters); every other failure rethrows.
const gitLines = (root, args) => {
  try {
    return git(root, args).split('\n').filter(Boolean);
  } catch (err) {
    if (err.status === 1) return [];
    throw err;
  }
};

export const budgetFor = (matchTotal) => (matchTotal <= 10 ? matchTotal : matchTotal <= 100 ? Math.ceil(matchTotal / 2) : 100);

// Hidden paths (any segment starting with a dot) are skipped: ripgrep's default, and the tool's rg command has no --hidden
// (tools/search_code.rb search_with_ripgrep). The local check in test-scope.mjs confirms this with the same binary.
export function isExcluded(path, excludeTests) {
  const segments = path.split('/');
  if (segments.some((s) => s.startsWith('.') || EXCLUDED_NAMES.includes(s))) return true;
  return excludeTests && segments.slice(0, -1).some((s) => TEST_DIR_NAMES.includes(s));
}

export const inScopeOf = (path, scope) => scope === undefined || path === scope || path.startsWith(`${scope}/`);

const byPathLine = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.line - b.line);

export function parseGrepLines(output) {
  return output.split('\n').filter(Boolean).map((row) => {
    const first = row.indexOf(':');
    const second = row.indexOf(':', first + 1);
    return { path: row.slice(0, first), line: Number(row.slice(first + 1, second)) };
  });
}

// Matches as the tool would enumerate them: tracked *.rb, excluded names removed, scope applied, path then line order.
export function rowsFor(root, pattern, scope, excludeTests) {
  const output = gitLines(root, ['grep', '-n', '-F', '-e', pattern, '--', '*.rb']).join('\n');
  return parseGrepLines(output)
    .filter((r) => !isExcluded(r.path, excludeTests) && inScopeOf(r.path, scope))
    .sort(byPathLine);
}

// Assumptions the expectations rely on. Any problem makes the oracle refuse to produce ground truth.
export function assertFixtureAssumptions(root) {
  const problems = [];
  const head = git(root, ['rev-parse', 'HEAD']).trim();
  if (head !== REVISION) problems.push(`fixture HEAD ${head} is not ${REVISION}`);
  if (git(root, ['status', '--porcelain']).trim() !== '') problems.push('fixture worktree is not clean');
  const rb = gitLines(root, ['ls-files', '--', '*.rb']);
  const sensitive = rb.filter(isSensitive);
  const nonAscii = rb.filter((p) => /[^\x20-\x7e]/.test(p));
  const configured = gitLines(root, ['grep', '-l', '-F', '-e', 'RailsAiContext', '--', '*.rb']);
  if (sensitive.length) problems.push(`tracked .rb matching a declared sensitive pattern (would be dropped): ${sensitive.join(', ')}`);
  if (nonAscii.length) problems.push(`non-ASCII .rb paths (byte order assumption): ${nonAscii.join(', ')}`);
  if (configured.length) problems.push(`tracked .rb configuring RailsAiContext (defaults may not hold): ${configured.join(', ')}`);
  if (gitLines(root, ['ls-files', '--', '.rails-ai-context.yml']).length) problems.push('.rails-ai-context.yml is tracked');
  const ignored = gitLines(root, ['ls-files', '-ci', '--exclude-standard', '--', '*.rb']);
  if (ignored.length) problems.push(`tracked .rb matched by ignore rules (ripgrep would skip it): ${ignored.join(', ')}`);
  if (existsSync(join(root, '.ignore')) || existsSync(join(root, '.rgignore'))) problems.push('root .ignore or .rgignore present (ripgrep would honour it)');
  return problems;
}

function contentExpectation(arm, rows) {
  const { id, kind } = arm;
  if (rows.length > CAP) throw new Error(`${id}: ${rows.length} matches exceed the cap; use a truncated or window arm`);
  if (kind === 'positive' && rows.length === 0) throw new Error(`${id}: positive arm has no oracle match`);
  if (kind === 'negative' && rows.length > 0) throw new Error(`${id}: negative arm has ${rows.length} oracle matches`);
  const label = arm.args.path ?? (kind === 'negative' ? 'app' : null);
  return { id, kind, label, oracle_matches: rows.length, entries: rows.map(({ path, line }) => ({ path, line })) };
}

function windowExpectation(arm, rows) {
  if (rows.length <= CAP) throw new Error(`${arm.id}: ${rows.length} matches do not exceed the cap; truncation not exercised`);
  const scanned = rows.slice(0, CAP);
  const offset = arm.args.offset ?? 0;
  const size = arm.args.limit ?? budgetFor(CAP);
  const entries = scanned.slice(offset, offset + size);
  const hint = offset + size < CAP
    ? { from: offset + 1, to: offset + entries.length, total: CAP, plus: true, next: offset + size }
    : null;
  return {
    id: arm.id,
    kind: arm.kind,
    label: arm.args.path ?? null,
    oracle_matches: rows.length,
    header: { total: CAP, plus: true, scanned: CAP, shown: entries.length },
    entries: entries.map(({ path, line }) => ({ path, line })),
    hint,
  };
}

export function expectedFor(arm, root) {
  if (arm.kind === 'determinism') return { id: arm.id, kind: arm.kind, baseline: arm.baseline };
  if (arm.kind === 'refusal_not_found' || arm.kind === 'refusal_not_allowed') {
    return { id: arm.id, kind: arm.kind, path: arm.args.path };
  }
  const rows = rowsFor(root, arm.args.pattern, arm.args.path, arm.args.exclude_tests);
  if (arm.kind === 'positive' || arm.kind === 'negative') return contentExpectation(arm, rows);
  if (arm.kind === 'truncated' || arm.kind === 'window') return windowExpectation(arm, rows);
  throw new Error(`${arm.id}: unknown kind ${arm.kind}`);
}

export function buildGroundTruth(plan, root) {
  const problems = assertFixtureAssumptions(root);
  if (problems.length) throw new Error(`fixture assumptions violated:\n  ${problems.join('\n  ')}`);
  return {
    schema: 'gt-scope-v2',
    status: 'v2.1',
    revision: REVISION,
    cap: CAP,
    arms: plan.map((arm) => expectedFor(arm, root)),
  };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const opts = {};
  for (let i = 2; i < process.argv.length; i += 2) opts[process.argv[i].slice(2)] = process.argv[i + 1];
  const plan = JSON.parse(readFileSync(opts.plan, 'utf8'));
  const truth = buildGroundTruth(plan, resolve(opts.fixture));
  writeFileSync(opts.out, `${JSON.stringify(truth, null, 2)}\n`);
  console.log(JSON.stringify(truth.arms.map(({ id, kind, oracle_matches: n, entries }) => ({ id, kind, oracle_matches: n, entries: entries?.length })), null, 2));
}

