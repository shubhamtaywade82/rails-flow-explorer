import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RELEASE_TAG_RE = /^v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/;

function manifestErrors(manifest) {
  const errors = [];
  if (!manifest || manifest.name !== "rfe-mcp") {
    errors.push(`expected package name "rfe-mcp", got ${JSON.stringify(manifest?.name)}`);
  }
  if (manifest?.private !== false) errors.push("packages/mcp-server/package.json must set private: false");
  if (!manifest?.license || manifest.license === "UNLICENSED") {
    errors.push(`packages/mcp-server/package.json requires a public license (got ${JSON.stringify(manifest?.license)})`);
  }
  if (manifest?.publishConfig?.access !== "public") {
    errors.push('packages/mcp-server/package.json must set publishConfig.access: "public"');
  }
  if (typeof manifest?.repository?.url !== "string" || manifest.repository.url.length === 0) {
    errors.push("packages/mcp-server/package.json must declare repository.url");
  }
  if (!manifest?.bin || typeof manifest.bin["rfe-mcp"] !== "string") {
    errors.push("packages/mcp-server/package.json must declare bin['rfe-mcp']");
  }
  if (typeof manifest?.version !== "string" || manifest.version.length === 0) {
    errors.push("packages/mcp-server/package.json is missing version");
  }
  return errors;
}

function tagErrors(tag, version) {
  if (tag === undefined) return [];
  const match = RELEASE_TAG_RE.exec(tag);
  if (match === null) return [`release tag ${JSON.stringify(tag)} must match vMAJOR.MINOR.PATCH`];
  if (match[1] !== version) return [`release tag ${tag} does not match package version ${version}`];
  return [];
}

function registryErrors(spec, registry, resume) {
  if (registry.kind === "absent") return [];
  if (registry.kind === "present") {
    return [resume ? `resume: ${spec} is already published; nothing left to publish` : `${spec} is already published on npm`];
  }
  return [`${spec}: registry check failed (${registry.message})`];
}

/** Evaluate release readiness for rfe-mcp fail-closed without performing network writes. */
export function planReleasePreflight(input) {
  const { tag, manifest, registry, resume = false } = input;
  const spec = `${manifest?.name ?? "unknown"}@${manifest?.version ?? "unknown"}`;
  const errors = [
    ...manifestErrors(manifest),
    ...tagErrors(tag, manifest?.version),
    ...registryErrors(spec, registry, resume),
  ];
  return errors.length > 0 ? { ok: false, errors } : { ok: true, plan: [spec] };
}

function queryRegistry(spec) {
  try {
    const out = execFileSync("npm", ["view", spec, "version", "--json"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { kind: "present", version: JSON.parse(out.trim()) };
  } catch (err) {
    const stderr = err && typeof err === "object" && "stderr" in err ? String(err.stderr) : "";
    if (/E404|404 Not Found/i.test(stderr)) return { kind: "absent" };
    return { kind: "error", message: stderr.trim() || String(err) };
  }
}

function main() {
  const pkgPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../packages/mcp-server/package.json");
  const manifest = JSON.parse(readFileSync(pkgPath, "utf8"));
  const registry = queryRegistry(`${manifest.name}@${manifest.version}`);
  const result = planReleasePreflight({
    tag: process.env.RELEASE_TAG,
    manifest,
    registry,
    resume: process.env.RELEASE_RESUME === "true",
  });
  if (!result.ok) {
    for (const error of result.errors) console.error(`release-preflight: ${error}`);
    process.exit(1);
  }
  console.log(`release-preflight ok: ${result.plan.join(", ")}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
