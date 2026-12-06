// Canonical JSON for the E-REAL pins, the covered-artifact digest and the approval payloads. Pure: no I/O.
// The domain is JSON only: null, booleans, finite numbers, strings, arrays, and plain objects. Any other value throws, so two
// distinct inputs can never share a canonical form. Object keys are sorted by UTF-16 code unit at every depth; array order is
// kept; the input is never mutated. Accessors, symbols, non-enumerable properties, sparse arrays, arrays with extra named
// properties, cycles, and non-plain prototypes are all rejected.
import { createHash } from 'node:crypto';

const fail = (path, why) => { throw new TypeError(`canonical JSON: ${why} at ${path}`); };

function encode(value, path, active) {
  if (value === null) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) fail(path, `non-finite number ${String(value)}`);
    return JSON.stringify(value);
  }
  if (typeof value !== 'object') fail(path, `unsupported type ${typeof value}`);
  if (active.has(value)) fail(path, 'cycle');
  active.add(value);
  try {
    return Array.isArray(value) ? encodeArray(value, path, active) : encodeObject(value, path, active);
  } finally {
    active.delete(value);
  }
}

function encodeArray(value, path, active) {
  if (Object.getPrototypeOf(value) !== Array.prototype) fail(path, 'array with a foreign prototype');
  const own = Reflect.ownKeys(value);
  if (own.length !== value.length + 1) fail(path, 'array with holes or extra properties');
  const items = [];
  for (let i = 0; i < value.length; i += 1) {
    const desc = Object.getOwnPropertyDescriptor(value, i);
    if (!desc) fail(`${path}[${i}]`, 'sparse array hole');
    if (!('value' in desc)) fail(`${path}[${i}]`, 'accessor property');
    items.push(encode(desc.value, `${path}[${i}]`, active));
  }
  return `[${items.join(',')}]`;
}

function encodeObject(value, path, active) {
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) fail(path, 'non-plain object');
  const keys = Reflect.ownKeys(value);
  if (keys.some((k) => typeof k === 'symbol')) fail(path, 'symbol-keyed property');
  const members = keys.sort().map((k) => {
    const desc = Object.getOwnPropertyDescriptor(value, k);
    if (!desc.enumerable) fail(`${path}.${k}`, 'non-enumerable property');
    if (!('value' in desc)) fail(`${path}.${k}`, 'accessor property');
    return `${JSON.stringify(k)}:${encode(desc.value, `${path}.${k}`, active)}`;
  });
  return `{${members.join(',')}}`;
}

// The canonical text of a JSON-domain value. Throws on anything outside the domain.
export function stableStringify(value) {
  return encode(value, '$', new Set());
}

// The content hash: sha256 of the canonical text. It is distinct from the sha256 of a file's raw bytes.
export const canonicalSha256 = (value) => createHash('sha256').update(stableStringify(value)).digest('hex');
