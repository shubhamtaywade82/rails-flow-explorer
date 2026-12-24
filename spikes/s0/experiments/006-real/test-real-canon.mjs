// Canonical JSON domain and pins. Run: node --test test-real-canon.mjs
// Pure: no keys, no network, no server. Reads the committed artefacts read-only.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stableStringify, canonicalSha256 } from './real-canon.mjs';
import * as pins from './real-pins.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const bytesSha = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const jsonAt = (name) => JSON.parse(readFileSync(join(HERE, name), 'utf8'));

describe('the pins reproduce from the committed artefacts under the strict domain', () => {
  test('the ground-truth canonical pin, the oracle canonical pin and the two file-byte pins are unchanged', () => {
    assert.equal(canonicalSha256(jsonAt('real-ground-truth.json')), pins.GROUND_TRUTH_CANONICAL_SHA256);
    assert.equal(canonicalSha256(jsonAt('real-oracle-base.json')), pins.ORACLE_CANONICAL_SHA256);
    assert.equal(bytesSha(join(HERE, 'real-ground-truth.json')), pins.GROUND_TRUTH_FILE_SHA256);
    assert.equal(bytesSha(join(HERE, 'real-oracle-base.json')), pins.ORACLE_FILE_SHA256);
  });
  test('canonical hashes are distinct from raw file-byte hashes', () => {
    assert.notEqual(pins.GROUND_TRUTH_CANONICAL_SHA256, pins.GROUND_TRUTH_FILE_SHA256);
    assert.notEqual(pins.ORACLE_CANONICAL_SHA256, pins.ORACLE_FILE_SHA256);
  });
});

describe('ordering and determinism', () => {
  test('object keys are sorted at every depth, so key order in the input does not matter', () => {
    assert.equal(stableStringify({ b: 1, a: { d: 2, c: [{ y: 1, x: 2 }] } }), stableStringify({ a: { c: [{ x: 2, y: 1 }], d: 2 }, b: 1 }));
  });
  test('array order is kept and matters', () => {
    assert.notEqual(stableStringify([1, 2]), stableStringify([2, 1]));
  });
  test('keys are ordered by UTF-16 code unit, identically on every call', () => {
    const value = { 'é': 1, z: 2, A: 3 };
    assert.equal(stableStringify(value), '{"A":3,"z":2,"é":1}');
    assert.equal(stableStringify(value), stableStringify(value));
  });
  test('the input is never mutated', () => {
    const value = { z: [3, { y: 1, x: 2 }], a: 'x' };
    const before = JSON.stringify(value);
    stableStringify(value);
    assert.equal(JSON.stringify(value), before);
    assert.deepEqual(Object.keys(value), ['z', 'a']);
  });
  test('null-prototype objects are plain JSON objects', () => {
    const value = Object.create(null);
    value.k = 1;
    assert.equal(stableStringify(value), '{"k":1}');
  });
});

describe('values outside the JSON domain are refused, never silently collapsed', () => {
  const refuses = (value, pattern) => assert.throws(() => stableStringify(value), pattern);
  test('undefined, at the top level and inside containers', () => {
    refuses(undefined, /unsupported type undefined/);
    refuses([undefined], /unsupported type undefined/);
    refuses({ a: undefined }, /unsupported type undefined/);
  });
  test('NaN and the infinities', () => {
    refuses(NaN, /non-finite number/);
    refuses(Infinity, /non-finite number/);
    refuses([-Infinity], /non-finite number/);
  });
  test('sparse arrays and arrays with extra named properties', () => {
    const holed = new Array(2);
    holed[1] = 1;
    refuses(holed, /holes or extra properties/);
    const withExtra = [1];
    withExtra.note = 'x';
    refuses(withExtra, /holes or extra properties/);
  });
  test('Date and other non-plain objects, including class instances, Map and Set', () => {
    refuses(new Date(0), /non-plain object/);
    refuses(new Map(), /non-plain object/);
    refuses(new Set(), /non-plain object/);
    class Thing { constructor() { this.a = 1; } }
    refuses(new Thing(), /non-plain object/);
    assert.throws(() => stableStringify(Object.create(Array.prototype)), { name: 'TypeError', message: 'canonical JSON: non-plain object at $' });
  });
  test('functions, symbols and BigInt', () => {
    refuses(() => 1, /unsupported type function/);
    refuses(Symbol('s'), /unsupported type symbol/);
    refuses(1n, /unsupported type bigint/);
  });
  test('accessor properties, non-enumerable properties and symbol keys', () => {
    refuses({ get a() { return 1; } }, /accessor property/);
    const hidden = {};
    Object.defineProperty(hidden, 'h', { value: 1, enumerable: false });
    refuses(hidden, /non-enumerable property/);
    const sym = { a: 1 };
    sym[Symbol('k')] = 2;
    refuses(sym, /symbol-keyed property/);
  });
  test('cycles', () => {
    const cyclic = { a: 1 };
    cyclic.self = cyclic;
    refuses(cyclic, /cycle/);
  });
  test('the cases that collided before are now distinct errors, not equal hashes', () => {
    assert.throws(() => canonicalSha256([undefined]));
    assert.throws(() => canonicalSha256(NaN));
    assert.notEqual(canonicalSha256([]), canonicalSha256([null]));
  });
});
