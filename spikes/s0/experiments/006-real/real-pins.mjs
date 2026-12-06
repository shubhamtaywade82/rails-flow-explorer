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

// Canonical content pins: sha256 of stableStringify (real-canon.mjs) of the parsed artifact. They detect a change of any value,
// such as one expected file replaced by another, even when every count is unchanged.
export const GROUND_TRUTH_CANONICAL_SHA256 = 'a4c0ff73209d18946b4992b435994ec2685654e51c1aea2a76d8414fdb0eb9a3';
export const ORACLE_CANONICAL_SHA256 = 'f6d055b952b4558c4a076ae6ad7ce0c9586015c206b3c770807f6b0aadb60bb3';
// Raw-byte pins: sha256 of each file's bytes. They are checked independently of the canonical pins.
export const GROUND_TRUTH_FILE_SHA256 = '64758a248ffa5075ec9b7246b85cd98bdddbbac91df134a1ca6aaf63bc8fd55d';
export const ORACLE_FILE_SHA256 = '6b5f6a3f5b4a69ea3c8c31074475824d66e66e11163ff5c5fea1d30cca5346dc';

// The verifying key for execution authorisations (Ed25519, PEM). It is deliberately null in this revision. Pinning a key is a
// separate, reviewed change, and the matching private key must be held by the human owner, never by this environment.
// While the key is null, no approval can verify, so nothing can be authorised. The trust root and its out-of-band
// fingerprint check are described in approval-register.md section 'Trust root'.
export const AUTHORIZATION_PUBLIC_KEY_PEM = null;
