// Stable serialisation and content hashing for the E-REAL pins. Pure: no I/O.
// Object keys are sorted at every depth and arrays keep their order, so the hash depends only on the content, never on
// the key order a file happens to use.
import { createHash } from 'node:crypto';

export function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const body = Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`);
    return `{${body.join(',')}}`;
  }
  return JSON.stringify(value);
}

export const canonicalSha256 = (value) => createHash('sha256').update(stableStringify(value)).digest('hex');
