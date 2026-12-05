#!/usr/bin/env node
// E-LEX pre-registration checks. Local, read-only git queries against the fixture commit.
// Never calls the upstream tool. Emits booleans and counts only; no source text.
// Predicts the reachable ceiling of each candidate term-to-call mapping before any upstream call.
// Usage: node fixture-checks.mjs <out-json>
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SPIKE = resolve(HERE, '..', '..');
const FIXTURE = '/home/user/expense_pro-s0-fixture';
const REV = '7529de07d3b89858c2378e1b77df860dcab4760c';
const SCOPE = ['app/**/*.rb', 'lib/**/*.rb'];
// Pre-registered per-call line limit. Any call whose in-scope line count exceeds it is flagged.
const LINE_LIMIT = 2000;

// Frozen against ground-truth/expected-results.yml; consistency is asserted below.
const QUERIES = {
  'Q-INVOICE': { terms: ['generate invoice', 'invoice generation', 'billing invoice'], targets: ['GT-LX-01', 'GT-LX-02'] },
  'Q-NOTIFICATION': { terms: ['send notification', 'customer alert', 'delivery'], targets: ['GT-LX-03', 'GT-LX-04'] },
  'Q-EXPORT': { terms: ['export report', 'csv export', 'report download'], targets: ['GT-LX-05', 'GT-LX-06'] },
  'Q-REFUND': { terms: ['process refund', 'refund payment', 'payment reversal'], targets: ['GT-LX-07', 'GT-LX-08'] },
  'Q-ACCESS': { terms: ['authorize access', 'access policy', 'permission check'], targets: ['GT-LX-09', 'GT-LX-10'] },
};
const TARGETS = {
  'GT-LX-01': 'app/services/billing/invoice_service.rb',
  'GT-LX-02': 'app/services/invoice_generator.rb',
  'GT-LX-03': 'app/services/notifications/delivery_service.rb',
  'GT-LX-04': 'app/services/notifications/notification_dispatcher.rb',
  'GT-LX-05': 'app/services/reports/csv_exporter.rb',
  'GT-LX-06': 'app/jobs/exports/report_download_job.rb',
  'GT-LX-07': 'app/services/payments/refund_processor.rb',
  'GT-LX-08': 'app/services/refunds/create.rb',
  'GT-LX-09': 'app/policies/users/access_policy.rb',
  'GT-LX-10': 'app/services/authorization/permission_checker.rb',
};

const manifest = readFileSync(join(SPIKE, 'ground-truth', 'expected-results.yml'), 'utf8');
const manifestConsistent = Object.values(TARGETS).every((f) => manifest.includes(f));

const git = (args) => execFileSync('git', ['-C', FIXTURE, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const gitOrEmpty = (args) => { try { return git(args); } catch { return ''; } };
const fileExists = (file) => { try { git(['cat-file', '-e', `${REV}:${file}`]); return true; } catch { return false; } };
const rowsOf = (args) => gitOrEmpty(args).split('\n').filter(Boolean);

// Files (repo-relative) in scope containing the fixed string, case-insensitive.
const filesFor = (s) => rowsOf(['grep', '-i', '-l', '-F', '-e', s, REV, '--', ...SCOPE]).map((r) => r.slice(REV.length + 1));
// Total in-scope matching lines for the fixed string.
function linesFor(s) {
  const rows = rowsOf(['grep', '-i', '-c', '-F', '-e', s, REV, '--', ...SCOPE]);
  return rows.reduce((sum, r) => sum + Number(r.slice(r.lastIndexOf(':') + 1)), 0);
}
const literalFiles = (phrase) => rowsOf(['grep', '-i', '-l', '-F', '-e', phrase, REV, '--', ...SCOPE]).map((r) => r.slice(REV.length + 1));

const tokensOf = (term) => term.split(' ');
const andFiles = (term) => tokensOf(term).map(filesFor).reduce((a, b) => a.filter((f) => b.includes(f)));
const unionFiles = (term) => [...new Set(tokensOf(term).flatMap(filesFor))];

const termAnalysis = {};
for (const q of Object.values(QUERIES)) {
  for (const term of q.terms) {
    const tokenLines = Object.fromEntries(tokensOf(term).map((t) => [t, linesFor(t)]));
    termAnalysis[term] = {
      tokens: tokensOf(term),
      token_lines_in_scope: tokenLines,
      exceeds_line_limit: Object.values(tokenLines).some((n) => n > LINE_LIMIT),
      literal_phrase_files: literalFiles(term).length,
      and_keyword_files: andFiles(term).length,
      or_keyword_files: unionFiles(term).length,
    };
  }
}

const targets = Object.entries(TARGETS).map(([id, file]) => {
  const qid = Object.keys(QUERIES).find((k) => QUERIES[k].targets.includes(id));
  const terms = QUERIES[qid].terms;
  return {
    id,
    query: qid,
    file,
    exists_at_revision: fileExists(file),
    reachable: {
      literal_phrase: terms.some((t) => literalFiles(t).includes(file)),
      keyword_and: terms.some((t) => andFiles(t).includes(file)),
      keyword_or: terms.some((t) => unionFiles(t).includes(file)),
    },
  };
});

const countReach = (mode) => targets.filter((t) => t.reachable[mode]).length;
const gtLx01Generate = linesFor('generate') > 0 && rowsOf(['grep', '-i', '-l', '-F', '-e', 'generate', REV, '--', TARGETS['GT-LX-01']]).length > 0;

const out = {
  experiment: '004-lexical',
  stage: 'pre-registration local checks (no upstream calls)',
  fixture_commit_sha: REV,
  manifest_sha256: createHash('sha256').update(manifest).digest('hex'),
  manifest_targets_consistent: manifestConsistent,
  all_targets_exist: targets.every((t) => t.exists_at_revision),
  gt_lx_01_note_file_must_not_contain_generate: { contains_generate: gtLx01Generate, passes: !gtLx01Generate },
  line_limit_pre_registered: LINE_LIMIT,
  term_analysis: termAnalysis,
  targets,
  ceilings_before_ranking_cut: {
    targets_total: targets.length,
    literal_phrase: countReach('literal_phrase'),
    keyword_and: countReach('keyword_and'),
    keyword_or: countReach('keyword_or'),
    note: 'in-scope file-level reachability of each mapping, before the top-30 cut and before any upstream ranking. Upper bounds, not results.',
  },
};

writeFileSync(resolve(process.argv[2]), `${JSON.stringify(out, null, 2)}\n`);
console.log(JSON.stringify({
  manifest_targets_consistent: out.manifest_targets_consistent,
  all_targets_exist: out.all_targets_exist,
  gt_lx_01_passes: out.gt_lx_01_note_file_must_not_contain_generate.passes,
  ceilings: out.ceilings_before_ranking_cut,
  per_target: targets.map((t) => `${t.id} phrase=${t.reachable.literal_phrase} and=${t.reachable.keyword_and} or=${t.reachable.keyword_or}`),
  terms_over_line_limit: Object.entries(termAnalysis).filter(([, v]) => v.exceeds_line_limit).map(([t]) => t),
  and_vs_or_file_counts: Object.fromEntries(Object.entries(termAnalysis).map(([t, v]) => [t, `and=${v.and_keyword_files} or=${v.or_keyword_files}`])),
}, null, 2));
