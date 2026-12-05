// E-REAL pins. Provenance facts fixed when the protocol was written. The scorer checks every input against these values,
// never against labels inside the input itself. Changing a pin is a new protocol revision, not an edit here.
export const BASE_SHA = '6b5d0f762170e61644106ac940ed68b496eb6e68';
export const MANIFEST_SHA256 = '5c1ae70bf3c99d815bdda6c76c2b9f09e9c1b3e0635dfdb92b3b1484275490c3';   // spikes/s0/ground-truth/expected-results.yml
export const PAIR_COUNT = 31;
export const UNIQUE_FILE_COUNT = 29;
export const QUERY_COUNT = 5;
export const TOKEN_COUNT = 39;
export const ROOTS = ['app', 'lib'];
export const CALL_COUNT = 78;
export const IN_SCOPE_UNIVERSE = 145;
export const MAX_SEARCH_RESULTS = 200;

// Content pins. Each is the sha256 of JSON.stringify(parsed artifact) at this revision, so the scorer detects a change of
// any value (for example one expected file replaced by another) even when every count is unchanged.
export const GROUND_TRUTH_CANONICAL_SHA256 = '92f60baf7ee7261cede35c90560bbb293d6dec611b1bb9ecd720da597b009f2f';
export const ORACLE_CANONICAL_SHA256 = '4989dc3b349ebb7e9f3e04566e756ca99d4470036325a74ccf8663681f4db512';
// The derived file's bytes, for the byte-level regeneration check in the execution gate (real-gate.mjs).
export const GROUND_TRUTH_FILE_SHA256 = '64758a248ffa5075ec9b7246b85cd98bdddbbac91df134a1ca6aaf63bc8fd55d';
