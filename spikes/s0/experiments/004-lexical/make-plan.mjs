#!/usr/bin/env node
// Builds the frozen E-LEX call plan from protocol.md. Deterministic; makes no upstream calls.
// Usage: node make-plan.mjs <out-json>
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Frozen against ground-truth/expected-results.yml (lexical_queries). Terms verbatim.
const QUERIES = {
  'Q-INVOICE': ['generate invoice', 'invoice generation', 'billing invoice'],
  'Q-NOTIFICATION': ['send notification', 'customer alert', 'delivery'],
  'Q-EXPORT': ['export report', 'csv export', 'report download'],
  'Q-REFUND': ['process refund', 'refund payment', 'payment reversal'],
  'Q-ACCESS': ['authorize access', 'access policy', 'permission check'],
};
// Pre-registered per-call line limit (protocol section 3).
const LINE_LIMIT = 2000;

// Case-insensitive without depending on the tool's undocumented case behaviour: each letter becomes a character class.
const caseless = (token) => [...token]
  .map((c) => (/[a-z]/i.test(c) ? `[${c.toLowerCase()}${c.toUpperCase()}]` : c))
  .join('');
// Distinct tokens per query, in first-appearance order.
const distinctTokens = (terms) => [...new Set(terms.flatMap((t) => t.split(' ')))];

const steps = [];
for (const [query, terms] of Object.entries(QUERIES)) {
  for (const token of distinctTokens(terms)) {
    steps.push({
      name: `${query}-${token}`,
      query,
      token,
      method: 'tools/call',
      tool: 'rails_search_code',
      arguments: {
        pattern: caseless(token),
        match_type: 'any',
        file_type: 'rb',
        exclude_tests: true,
        exact_match: false,
        group_by_file: false,
        context_lines: 0,
        limit: LINE_LIMIT,
      },
    });
  }
}

writeFileSync(resolve(process.argv[2]), `${JSON.stringify(steps, null, 2)}\n`);
console.log(`steps: ${steps.length}`);
