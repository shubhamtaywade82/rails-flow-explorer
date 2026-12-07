// Caller benchmark. Starts rfe-mcp over stdio against a Rails repository, asks rfe_impact_analysis for the direct
// callers of each case's focus symbol, and scores the returned files against an expected set.
//
// Two expected-set sources, reported separately:
//   --reference lexical   expected = Ruby files whose text contains the constant name (word boundary), minus the
//                         definition file. This reproduces the original acceptance measurement. It is a lexical
//                         reference, not semantic ground truth.
//   --cases <file>        expected = adjudicated sets from a JSON cases file (see benchmarks/callers/README.md).
//
// Usage: node callers-benchmark.mjs --bundle <rfe-mcp.mjs> --repo <rails-root> (--reference lexical | --cases <f>)
//        [--models A,B,...] [--json <out>]
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { parseArgs } from "node:util";

const SKIP_DIRS = new Set([".git", "node_modules", ".ai-kit", "vendor", "tmp", "log", "coverage", "public", "storage"]);
const TIMEOUT_MS = 120_000;

export function lexicalExpectedFiles(repo, model, definitionFile) {
  const pattern = new RegExp(`\\b${model}\\b`);
  const hits = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (SKIP_DIRS.has(entry.name) || entry.isSymbolicLink()) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith(".rb")) {
        const rel = relative(repo, full);
        if (rel !== definitionFile && pattern.test(readFileSync(full, "utf8"))) hits.push(rel);
      }
    }
  };
  walk(repo);
  return hits.sort();
}

export function score(predicted, expected) {
  const p = new Set(predicted);
  const e = new Set(expected);
  const tp = [...p].filter((f) => e.has(f));
  const fp = [...p].filter((f) => !e.has(f));
  const fn = [...e].filter((f) => !p.has(f));
  const precision = p.size === 0 ? null : tp.length / p.size;
  const recall = e.size === 0 ? null : tp.length / e.size;
  return { tp: tp.sort(), fp: fp.sort(), fn: fn.sort(), precision, recall };
}

export function startServer(bundle, repo, cacheDir) {
  const child = spawn(process.execPath, [bundle, "--repo", repo], {
    cwd: repo,
    env: { ...process.env, XDG_CACHE_HOME: cacheDir },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const waiters = new Map();
  let buffer = "";
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    for (let end = buffer.indexOf("\n"); end >= 0; end = buffer.indexOf("\n")) {
      const line = buffer.slice(0, end).trim();
      buffer = buffer.slice(end + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      waiters.get(msg.id)?.(msg);
      waiters.delete(msg.id);
    }
  });
  let nextId = 1;
  const call = (method, params) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => reject(new Error(`${method} timed out`)), TIMEOUT_MS);
      waiters.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  return { child, call };
}

export function parseEnvelope(msg) {
  const text = msg.result?.content?.[0]?.text;
  if (!text) throw new Error(`no content in response: ${JSON.stringify(msg).slice(0, 200)}`);
  return JSON.parse(text);
}

// Returns the files the provider lists as callers, and the subset the source scan confirmed.
export async function impactCallers(client, repoId, model) {
  const msg = await client.call("tools/call", {
    name: "rfe_impact_analysis",
    arguments: { repoId, query: model, focusNodeId: `model:${model}`, limit: 200 },
  });
  const impact = parseEnvelope(msg).data ?? {};
  const callers = impact.directCallers ?? [];
  const confirmed = callers.filter((c) => c.verification === "confirmed" && c.file);
  // The provider's own output: graph callers plus the matches the provider reported that are not code callers.
  // Callers the source scan added (ids prefixed "source-reference:") are excluded, so this matches the pre-verification output.
  const providerReported = [...callers.filter((c) => !c.id.startsWith("source-reference:")), ...(impact.textualReferences ?? [])];
  return {
    all: [...new Set(providerReported.map((c) => c.file).filter(Boolean))],
    confirmed: [...new Set(confirmed.map((c) => c.file))],
    confirmedRelation: Object.fromEntries(confirmed.map((c) => [c.file, c.relation ?? null])),
    verification: impact.verification ?? null,
    textualCount: (impact.textualReferences ?? []).length,
  };
}

// Changed-file mode: the change is the model's definition file. Same output shape as impactCallers.
export async function changedCallers(client, repoId, model, definitionFile) {
  const msg = await client.call("tools/call", {
    name: "rfe_get_changed_impact",
    arguments: { repoId, query: model, files: [definitionFile], limit: 200 },
  });
  const impact = parseEnvelope(msg).data ?? {};
  const callers = impact.directCallers ?? [];
  const confirmed = callers.filter((c) => c.verification === "confirmed" && c.file);
  const providerReported = [...callers.filter((c) => !c.id.startsWith("source-reference:")), ...(impact.textualReferences ?? [])];
  return {
    all: [...new Set(providerReported.map((c) => c.file).filter(Boolean))],
    confirmed: [...new Set(confirmed.map((c) => c.file))],
    confirmedRelation: Object.fromEntries(confirmed.map((c) => [c.file, c.relation ?? null])),
    verification: impact.verification ?? null,
    textualCount: (impact.textualReferences ?? []).length,
  };
}

async function main() {
  const { values } = parseArgs({
    options: {
      bundle: { type: "string" },
      repo: { type: "string" },
      reference: { type: "string" },
      cases: { type: "string" },
      models: { type: "string" },
      json: { type: "string" },
      changed: { type: "boolean", default: false },
    },
  });
  if (!values.bundle || !values.repo) throw new Error("--bundle and --repo are required");
  if (!values.reference && !values.cases) throw new Error("give --reference lexical or --cases <file>");
  const cache = mkdtempSync(join(tmpdir(), "rfe-callers-bench-"));
  const { child, call } = startServer(values.bundle, values.repo, cache);
  try {
    await call("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "callers-bench", version: "0" } });
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
    const repoId = parseEnvelope(await call("tools/call", { name: "rfe_list_repositories", arguments: {} })).data.repos[0].id;
    const client = { call };
    const models = values.models ? values.models.split(",") : undefined;
    const results = await runCases(client, repoId, values, models);
    if (values.json) writeFileSync(values.json, JSON.stringify(results, null, 2));
    printSummary(results);
  } finally {
    child.kill();
    rmSync(cache, { recursive: true, force: true });
  }
}

async function runCases(client, repoId, values, models) {
  const cases = values.cases ? JSON.parse(readFileSync(values.cases, "utf8")).cases : undefined;
  const names = cases ? cases.map((c) => c.model) : models;
  const out = [];
  for (const model of names) {
    const expectedCase = cases?.find((c) => c.model === model);
    const definition = expectedCase?.definitionFile ?? defaultDefinition(model);
    const found = values.changed
      ? await changedCallers(client, repoId, model, definition)
      : await impactCallers(client, repoId, model);
    const expectedRelation = expectedCase ? Object.fromEntries(expectedCase.callers.map((c) => [c.file, c.relation])) : {};
    const expected = expectedCase ? Object.keys(expectedRelation) : lexicalExpectedFiles(values.repo, model, definition);
    out.push({
      model,
      reference: expectedCase ? "adjudicated" : "lexical",
      predicted: found.confirmed,
      predictedRelation: found.confirmedRelation,
      expectedRelation,
      expected,
      confirmed: score(found.confirmed, expected),
      all: score(found.all, expected),
      verification: found.verification,
      textualCount: found.textualCount,
    });
  }
  return out;
}

function round(value) {
  return Math.round(value * 1000) / 1000;
}

function totals(results, key) {
  const tp = results.reduce((n, r) => n + r[key].tp.length, 0);
  const fp = results.reduce((n, r) => n + r[key].fp.length, 0);
  const fn = results.reduce((n, r) => n + r[key].fn.length, 0);
  return { tp, fp, fn, precision: round(tp / (tp + fp || 1)), recall: round(tp / (tp + fn || 1)) };
}

// Recall is per truth relation. Precision is per the relation the provider's confirmed caller carries.
function byRelation(results) {
  const rows = {};
  const row = (name) => (rows[name] ??= { truth: 0, found: 0, predicted: 0, correct: 0 });
  for (const r of results) {
    for (const [file, relation] of Object.entries(r.expectedRelation)) {
      row(relation).truth++;
      if (r.predicted.includes(file)) row(relation).found++;
    }
    for (const [file, relation] of Object.entries(r.predictedRelation)) {
      row(relation ?? "unclassified").predicted++;
      if (r.expected.includes(file)) row(relation ?? "unclassified").correct++;
    }
  }
  for (const stats of Object.values(rows)) {
    stats.precision = round(stats.correct / (stats.predicted || 1));
    stats.recall = round(stats.found / (stats.truth || 1));
  }
  return rows;
}

function defaultDefinition(model) {
  return `app/models/${model.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase()}.rb`;
}

function printSummary(results) {
  console.log(JSON.stringify({
    models: results.length,
    confirmedCallers: totals(results, "confirmed"),
    allProviderOutput: totals(results, "all"),
    textualReferencesExcluded: results.reduce((n, r) => n + r.textualCount, 0),
    byRelation: byRelation(results),
  }, null, 2));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
