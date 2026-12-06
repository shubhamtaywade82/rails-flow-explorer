// The minimum Node.js runtime for make-freeze-real.mjs. It must equal the engine range in package.json, the engineStrict
// install check in pnpm-workspace.yaml, and the exact-version job in ci.yml. test-real-node-floor.mjs pins all three.
// This module has no side effects on import, so the tests may import it directly.
export const MINIMUM_NODE = '24.3.0';

// Parses "24.3.0" or "v24.3.0" into [major, minor, patch]. Returns null for anything that is not a plain release.
export function parseVersion(text) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(text));
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

// True when the version is at least the minimum, compared component by component. Anything unparseable is not supported.
export function meetsMinimum(version, minimum = MINIMUM_NODE) {
  const have = parseVersion(version);
  const need = parseVersion(minimum);
  if (!have || !need) return false;
  for (let i = 0; i < 3; i += 1) {
    if (have[i] !== need[i]) return have[i] > need[i];
  }
  return true;
}

// Throws unless the running runtime meets the minimum. It is called before the candidate is built, and it compares the
// version rather than the presence of a feature. Importing a module that calls it also fails, so nothing is written.
export function assertSupportedRuntime(version = process.versions.node) {
  if (!meetsMinimum(version)) {
    throw new Error(`make-freeze-real.mjs requires Node.js ${MINIMUM_NODE} or later; this runtime is ${version}. Nothing was written.`);
  }
}
