// Registry of frozen experiment inputs. Each entry names a freeze manifest and the hash-map sections in it that pin
// current frozen inputs. Keys are repository-root-relative, unless `base` is given, in which case they are relative to
// `base`. Historical hash maps (for example a superseded code version) are not listed: they describe past code.
// The same registry drives the integrity check (verify-frozen-inputs.mjs) and the lint exclusions (eslint.config.mjs),
// so a frozen input is never linted and never silently unverified.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const FROZEN_MANIFESTS = Object.freeze([
  { manifest: 'spikes/s0/experiments/003-booted-b1/freeze.json', sections: ['frozen_inputs_sha256'] },
  {
    manifest: 'spikes/s0/experiments/004-lexical/freeze.json',
    sections: ['frozen_inputs_sha256'],
    base: 'spikes/s0/experiments/004-lexical',
  },
  { manifest: 'spikes/s0/experiments/005-scope-v2/freeze.json', sections: ['frozen_inputs_sha256'] },
  { manifest: 'spikes/s0/experiments/005-scope-v2/freeze-v2.2.json', sections: ['frozen_inputs_sha256'] },
  {
    manifest: 'spikes/s0/experiments/005-scope-v2/freeze-v2.2.1.json',
    sections: ['v22_frozen_inputs_sha256', 'v221_files_sha256'],
  },
]);

const SHA256_HEX = /^[0-9a-f]{64}$/;

// Maps a manifest key to a repository-root-relative path. Paths that are absolute or leave the repository are refused.
export function resolveInputPath(entry, key) {
  const rel = normalize(entry.base ? join(entry.base, key) : key);
  const escapes = rel === '..' || rel.startsWith(`..${sep}`);
  if (key.trim() === '' || isAbsolute(rel) || escapes) {
    throw new Error(`frozen input path escapes the repository: ${JSON.stringify(key)} in ${entry.manifest}`);
  }
  return rel.split(sep).join('/');
}

// Reads the hash-map sections of one manifest. Every value must be a sha256 hex digest, or the manifest is rejected.
export function readFrozenEntries(repoRoot, entry) {
  const doc = JSON.parse(readFileSync(join(repoRoot, entry.manifest), 'utf8'));
  return entry.sections.flatMap((section) => {
    const map = doc[section];
    if (!map || typeof map !== 'object' || Array.isArray(map)) {
      throw new Error(`${entry.manifest}: section ${section} is missing or not an object`);
    }
    return Object.entries(map).map(([key, expected]) => {
      if (typeof expected !== 'string' || !SHA256_HEX.test(expected)) {
        throw new Error(`${entry.manifest}: ${section}[${JSON.stringify(key)}] is not a sha256 hex digest`);
      }
      return { manifest: entry.manifest, section, path: resolveInputPath(entry, key), expected };
    });
  });
}

// Every registered frozen input with its pinned hash. Throws if any manifest is malformed.
export function listFrozenInputs(repoRoot = REPO_ROOT, registry = FROZEN_MANIFESTS) {
  return registry.flatMap((entry) => readFrozenEntries(repoRoot, entry));
}

// Checks each registered frozen input. Status is 'ok', 'mismatch', 'missing' or 'unreadable'.
export function verifyFrozenInputs(repoRoot = REPO_ROOT, registry = FROZEN_MANIFESTS) {
  const results = listFrozenInputs(repoRoot, registry).map((input) => {
    const file = join(repoRoot, input.path);
    if (!existsSync(file)) return { ...input, status: 'missing', actual: null };
    let actual;
    try {
      actual = createHash('sha256').update(readFileSync(file)).digest('hex');
    } catch {
      return { ...input, status: 'unreadable', actual: null };
    }
    return { ...input, status: actual === input.expected ? 'ok' : 'mismatch', actual };
  });
  return { ok: results.every((r) => r.status === 'ok'), results };
}

// Sorted, de-duplicated repository-relative paths of every frozen input, for lint exclusion.
export function frozenInputPaths(repoRoot = REPO_ROOT, registry = FROZEN_MANIFESTS) {
  return [...new Set(listFrozenInputs(repoRoot, registry).map((input) => input.path))].sort();
}
