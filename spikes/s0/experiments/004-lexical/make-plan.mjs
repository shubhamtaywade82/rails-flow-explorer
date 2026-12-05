#!/usr/bin/env node
// Builds the frozen E-LEX call plan (protocol v1.1 section 3). Uses the same normalization as the scorer. No upstream calls.
// Usage: node make-plan.mjs <out-json>
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { LINE_LIMIT, caselessPattern, distinctTokens } from './lib-lexical.mjs';

// Terms verbatim from ground-truth/expected-results.yml, lexical_queries.
const QUERIES = {
  'Q-INVOICE': ['generate invoice', 'invoice generation', 'billing invoice'],
  'Q-NOTIFICATION': ['send notification', 'customer alert', 'delivery'],
  'Q-EXPORT': ['export report', 'csv export', 'report download'],
  'Q-REFUND': ['process refund', 'refund payment', 'payment reversal'],
  'Q-ACCESS': ['authorize access', 'access policy', 'permission check'],
};

const steps = Object.entries(QUERIES).flatMap(([query, terms]) => distinctTokens(terms).map((token) => ({
  name: `${query}-${token}`,
  query,
  token,
  method: 'tools/call',
  tool: 'rails_search_code',
  arguments: {
    pattern: caselessPattern(token),
    match_type: 'any',
    file_type: 'rb',
    exclude_tests: true,
    exact_match: false,
    group_by_file: false,
    context_lines: 0,
    limit: LINE_LIMIT,
  },
})));

writeFileSync(resolve(process.argv[2]), `${JSON.stringify(steps, null, 2)}\n`);
console.log(`steps: ${steps.length}`);
