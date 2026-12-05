#!/usr/bin/env node
// Builds the frozen plans and pre-registered ground truth for experiment 002 (definition and class).
// Ground truth comes from git grep over tracked files of the fixture worktree. No upstream tool is called.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURE = '/home/user/expense_pro-s0-fixture';
const FIXTURE_SHA = '7529de07d3b89858c2378e1b77df860dcab4760c';
const S0 = 'app/services/s0';

// Frozen S0-15 definition cases, derived from GT-SR-02..04 and VIS-01..06 in expected-results.yml.
const DEFINITIONS = [
  { id: 'd01', name: 'sum_items', frozen: 'GT-SR-02', expected: [{ symbol: 'S0::Visibility::BarePrivate', file: `${S0}/visibility/bare_private.rb` }] },
  { id: 'd02', name: 'total', frozen: 'GT-SR-02', expected: [{ symbol: 'S0::Visibility::BarePrivate', file: `${S0}/visibility/bare_private.rb` }] },
  { id: 'd03', name: 'internal_call', frozen: 'GT-SR-03', expected: [{ symbol: 'S0::Visibility::PrivateSymbol', file: `${S0}/visibility/private_symbol.rb` }] },
  { id: 'd04', name: 'build', frozen: 'GT-SR-04', expected: [{ symbol: 'S0::Visibility::SingletonScope', file: `${S0}/visibility/singleton_scope.rb` }] },
  { id: 'd05', name: 'hidden_factory', frozen: 'GT-SR-04', expected: [{ symbol: 'S0::Visibility::SingletonScope', file: `${S0}/visibility/singleton_scope.rb` }] },
  { id: 'd06', name: 'call', frozen: 'VIS-01,VIS-03', expected: [
    { symbol: 'Billing::InvoiceService', file: 'app/services/billing/invoice_service.rb' },
    { symbol: 'S0::Visibility::PrivateSymbol', file: `${S0}/visibility/private_symbol.rb` } ] },
];

// Frozen S0-16 class cases: all 17 unique frozen symbols.
const CLASSES = [
  ['c01', 'InvoiceService', 'GT-LX-01', 'Billing::InvoiceService', 'app/services/billing/invoice_service.rb'],
  ['c02', 'InvoiceGenerator', 'GT-LX-02', 'InvoiceGenerator', 'app/services/invoice_generator.rb'],
  ['c03', 'DeliveryService', 'GT-LX-03', 'Notifications::DeliveryService', 'app/services/notifications/delivery_service.rb'],
  ['c04', 'NotificationDispatcher', 'GT-LX-04', 'Notifications::NotificationDispatcher', 'app/services/notifications/notification_dispatcher.rb'],
  ['c05', 'CsvExporter', 'GT-LX-05', 'Reports::CsvExporter', 'app/services/reports/csv_exporter.rb'],
  ['c06', 'ReportDownloadJob', 'GT-LX-06', 'Exports::ReportDownloadJob', 'app/jobs/exports/report_download_job.rb'],
  ['c07', 'RefundProcessor', 'GT-LX-07', 'Payments::RefundProcessor', 'app/services/payments/refund_processor.rb'],
  ['c08', 'Create', 'GT-LX-08', 'Refunds::Create', 'app/services/refunds/create.rb'],
  ['c09', 'AccessPolicy', 'GT-LX-09', 'Users::AccessPolicy', 'app/policies/users/access_policy.rb'],
  ['c10', 'PermissionChecker', 'GT-LX-10', 'Authorization::PermissionChecker', 'app/services/authorization/permission_checker.rb'],
  ['c11', 'StatementBuilder', 'GT-SM-01', 'Accounting::StatementBuilder', 'app/services/accounting/statement_builder.rb'],
  ['c12', 'BarePrivate', 'GT-SR-02', 'S0::Visibility::BarePrivate', `${S0}/visibility/bare_private.rb`],
  ['c13', 'PrivateSymbol', 'GT-SR-03', 'S0::Visibility::PrivateSymbol', `${S0}/visibility/private_symbol.rb`],
  ['c14', 'SingletonScope', 'GT-SR-04', 'S0::Visibility::SingletonScope', `${S0}/visibility/singleton_scope.rb`],
  ['c15', 'Thing', 'GT-SR-05', 'S0::Reopened::Thing', [`${S0}/reopened/thing.rb`, 'lib/tasks/s0_reopened_thing_extension.rb']],
  ['c16', 'CompactStyle', 'GT-SR-06', 'S0::CompactStyle', `${S0}/compact_style.rb`],
  ['c17', 'Billable', 'GT-SR-07', 'Billable', 'app/models/concerns/billable.rb'],
];

const grepHits = (regex) => {
  const out = execFileSync('git', ['grep', '-n', '-E', regex, '--', '*.rb'], { cwd: FIXTURE, encoding: 'utf8' });
  return out.split('\n').filter(Boolean).map((line) => {
    const m = line.match(/^([^:]+):(\d+):/);
    return { file: m[1], line: Number(m[2]) };
  });
};
const defRegex = (name) => `^[[:space:]]*def[[:space:]]+(self\\.)?${name}([^A-Za-z0-9_?!]|$)`;
const classRegex = (name) => `^[[:space:]]*(class|module)[[:space:]]+([A-Za-z0-9_]+::)*${name}([^A-Za-z0-9_]|$)`;

const step = (id, name, match_type, limit, extra = {}) => ({
  name: `${id}-${name}`, method: 'tools/call', tool: 'rails_search_code',
  arguments: { pattern: name, match_type, exact_match: true, limit, context_lines: 0, ...extra },
});

const b1 = [
  ...DEFINITIONS.map((d) => ({ ...step(d.id, d.name, 'definition', d.name === 'call' ? 200 : 60), frozen_case: d.frozen, expected: d.expected })),
  ...CLASSES.map(([id, name, frozen, symbol, file]) => ({
    ...step(id, name, 'class', 60),
    frozen_case: frozen,
    expected: [{ symbol, file: Array.isArray(file) ? file : [file] }],
  })),
];
const VIS = [
  ['VIS-01', 'call', 'app/services/billing/invoice_service.rb', 'Billing::InvoiceService#call', 'public'],
  ['VIS-02', 'sum_items', `${S0}/visibility/bare_private.rb`, 'S0::Visibility::BarePrivate#sum_items', 'private'],
  ['VIS-03', 'call', `${S0}/visibility/private_symbol.rb`, 'S0::Visibility::PrivateSymbol#call', 'public'],
  ['VIS-04', 'internal_call', `${S0}/visibility/private_symbol.rb`, 'S0::Visibility::PrivateSymbol#internal_call', 'private'],
  ['VIS-05', 'build', `${S0}/visibility/singleton_scope.rb`, 'S0::Visibility::SingletonScope.build', 'public'],
  ['VIS-06', 'hidden_factory', `${S0}/visibility/singleton_scope.rb`, 'S0::Visibility::SingletonScope.hidden_factory', 'private'],
];
const b2 = VIS.map(([id, name, path, symbol, visibility]) => ({
  ...step(id, name, 'trace', 200, { path }), frozen_case: id, expected: [{ symbol, file: [path], visibility }],
}));

const truth = {
  experiment: '002-definition-class',
  fixture_commit_sha: FIXTURE_SHA,
  method: 'git grep -n -E over tracked *.rb files of the fixture worktree; file and line only, no text stored',
  definitions: Object.fromEntries(DEFINITIONS.map((d) => [d.name, grepHits(defRegex(d.name))])),
  classes: Object.fromEntries(CLASSES.map(([, name]) => [name, grepHits(classRegex(name))])),
};
writeFileSync(join(HERE, 'plan-b1-definition-class.json'), `${JSON.stringify(b1, null, 2)}\n`);
writeFileSync(join(HERE, 'plan-b2-visibility-trace.json'), `${JSON.stringify(b2, null, 2)}\n`);
writeFileSync(join(HERE, 'expected-truth.json'), `${JSON.stringify(truth, null, 2)}\n`);
console.log(`B1 steps: ${b1.length}, B2 steps: ${b2.length}`);
console.log('truth definitions:', Object.fromEntries(Object.entries(truth.definitions).map(([k, v]) => [k, v.length])));
console.log('truth classes:', Object.fromEntries(Object.entries(truth.classes).map(([k, v]) => [k, v.length])));
