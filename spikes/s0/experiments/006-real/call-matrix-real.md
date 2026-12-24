# E-REAL call matrix (78 search calls, readable rendering of `call-matrix-real.json`)

`call-matrix-real.json` is the machine record of the 78 calls. `make-call-matrix-real.mjs` generates that JSON from `real-ground-truth.json`, and regenerating it gives a byte-identical file. `real-plan.mjs` derives the same calls from the ground truth, and the scorer compares the JSON with that derivation (`scoring-design.md`, S-1). This file is a readable rendering of the JSON. No script in the repository writes it, so it has no generator of its own. Its 78 rows were checked against the JSON and against `real-oracle-base.json`. For each row, the #, name, token, pattern, root and used-by values match the JSON call with the same `seq`. The two oracle columns match the entry `token_scope["<token>|<root>"]` in `real-oracle-base.json`: the line count is `total_visible_lines`, and the truncation column is `yes` when `truncated` is true. The JSON's own `status` field reads `DRAFT_NOT_APPROVED`. This file carries no approval status of its own. The review decision on the plan is recorded in `approval-register.md`, row A-4. `used_by` lists every query whose token list contains the token, so a shared token is linked to both queries. Each call uses the parameters in `protocol.md` section 5.4.

| # | Name | Token | Pattern | Root (path) | Used by | Oracle: visible lines at base | Oracle: truncates at 200 |
|---|---|---|---|---|---|---|---|
| 001 | `RA-001-broker-app` | broker | `[bB][rR][oO][kK][eE][rR]` | app | REAL-01, REAL-03 | 260 | yes |
| 002 | `RA-002-broker-lib` | broker | `[bB][rR][oO][kK][eE][rR]` | lib | REAL-01, REAL-03 | 0 | no |
| 003 | `RA-003-trade-app` | trade | `[tT][rR][aA][dD][eE]` | app | REAL-01 | 283 | yes |
| 004 | `RA-004-trade-lib` | trade | `[tT][rR][aA][dD][eE]` | lib | REAL-01 | 0 | no |
| 005 | `RA-005-import-app` | import | `[iI][mM][pP][oO][rR][tT]` | app | REAL-01 | 87 | no |
| 006 | `RA-006-import-lib` | import | `[iI][mM][pP][oO][rR][tT]` | lib | REAL-01 | 0 | no |
| 007 | `RA-007-investment-app` | investment | `[iI][nN][vV][eE][sS][tT][mM][eE][nN][tT]` | app | REAL-01 | 147 | no |
| 008 | `RA-008-investment-lib` | investment | `[iI][nN][vV][eE][sS][tT][mM][eE][nN][tT]` | lib | REAL-01 | 0 | no |
| 009 | `RA-009-adapter-app` | adapter | `[aA][dD][aA][pP][tT][eE][rR]` | app | REAL-01 | 76 | no |
| 010 | `RA-010-adapter-lib` | adapter | `[aA][dD][aA][pP][tT][eE][rR]` | lib | REAL-01 | 0 | no |
| 011 | `RA-011-exchange-app` | exchange | `[eE][xX][cC][hH][aA][nN][gG][eE]` | app | REAL-01 | 83 | no |
| 012 | `RA-012-exchange-lib` | exchange | `[eE][xX][cC][hH][aA][nN][gG][eE]` | lib | REAL-01 | 0 | no |
| 013 | `RA-013-tax-app` | tax | `[tT][aA][xX]` | app | REAL-02, REAL-04 | 319 | yes |
| 014 | `RA-014-tax-lib` | tax | `[tT][aA][xX]` | lib | REAL-02, REAL-04 | 0 | no |
| 015 | `RA-015-document-app` | document | `[dD][oO][cC][uU][mM][eE][nN][tT]` | app | REAL-02 | 130 | no |
| 016 | `RA-016-document-lib` | document | `[dD][oO][cC][uU][mM][eE][nN][tT]` | lib | REAL-02 | 0 | no |
| 017 | `RA-017-upload-app` | upload | `[uU][pP][lL][oO][aA][dD]` | app | REAL-02 | 28 | no |
| 018 | `RA-018-upload-lib` | upload | `[uU][pP][lL][oO][aA][dD]` | lib | REAL-02 | 0 | no |
| 019 | `RA-019-parse-app` | parse | `[pP][aA][rR][sS][eE]` | app | REAL-02 | 110 | no |
| 020 | `RA-020-parse-lib` | parse | `[pP][aA][rR][sS][eE]` | lib | REAL-02 | 0 | no |
| 021 | `RA-021-extract-app` | extract | `[eE][xX][tT][rR][aA][cC][tT]` | app | REAL-02 | 70 | no |
| 022 | `RA-022-extract-lib` | extract | `[eE][xX][tT][rR][aA][cC][tT]` | lib | REAL-02 | 2 | no |
| 023 | `RA-023-form-app` | form | `[fF][oO][rR][mM]` | app | REAL-02 | 130 | no |
| 024 | `RA-024-form-lib` | form | `[fF][oO][rR][mM]` | lib | REAL-02 | 0 | no |
| 025 | `RA-025-16-app` | 16 | `16` | app | REAL-02 | 39 | no |
| 026 | `RA-026-16-lib` | 16 | `16` | lib | REAL-02 | 0 | no |
| 027 | `RA-027-ais-app` | ais | `[aA][iI][sS]` | app | REAL-02 | 283 | yes |
| 028 | `RA-028-ais-lib` | ais | `[aA][iI][sS]` | lib | REAL-02 | 1 | no |
| 029 | `RA-029-ocr-app` | ocr | `[oO][cC][rR]` | app | REAL-02 | 16 | no |
| 030 | `RA-030-ocr-lib` | ocr | `[oO][cC][rR]` | lib | REAL-02 | 0 | no |
| 031 | `RA-031-dhan-app` | dhan | `[dD][hH][aA][nN]` | app | REAL-03 | 144 | no |
| 032 | `RA-032-dhan-lib` | dhan | `[dD][hH][aA][nN]` | lib | REAL-03 | 0 | no |
| 033 | `RA-033-access-app` | access | `[aA][cC][cC][eE][sS][sS]` | app | REAL-03 | 68 | no |
| 034 | `RA-034-access-lib` | access | `[aA][cC][cC][eE][sS][sS]` | lib | REAL-03 | 0 | no |
| 035 | `RA-035-token-app` | token | `[tT][oO][kK][eE][nN]` | app | REAL-03 | 159 | no |
| 036 | `RA-036-token-lib` | token | `[tT][oO][kK][eE][nN]` | lib | REAL-03 | 0 | no |
| 037 | `RA-037-credential-app` | credential | `[cC][rR][eE][dD][eE][nN][tT][iI][aA][lL]` | app | REAL-03 | 115 | no |
| 038 | `RA-038-credential-lib` | credential | `[cC][rR][eE][dD][eE][nN][tT][iI][aA][lL]` | lib | REAL-03 | 0 | no |
| 039 | `RA-039-expiry-app` | expiry | `[eE][xX][pP][iI][rR][yY]` | app | REAL-03 | 11 | no |
| 040 | `RA-040-expiry-lib` | expiry | `[eE][xX][pP][iI][rR][yY]` | lib | REAL-03 | 0 | no |
| 041 | `RA-041-refresh-app` | refresh | `[rR][eE][fF][rR][eE][sS][hH]` | app | REAL-03 | 16 | no |
| 042 | `RA-042-refresh-lib` | refresh | `[rR][eE][fF][rR][eE][sS][hH]` | lib | REAL-03 | 0 | no |
| 043 | `RA-043-current-app` | current | `[cC][uU][rR][rR][eE][nN][tT]` | app | REAL-03 | 393 | yes |
| 044 | `RA-044-current-lib` | current | `[cC][uU][rR][rR][eE][nN][tT]` | lib | REAL-03 | 0 | no |
| 045 | `RA-045-user-app` | user | `[uU][sS][eE][rR]` | app | REAL-03 | 642 | yes |
| 046 | `RA-046-user-lib` | user | `[uU][sS][eE][rR]` | lib | REAL-03 | 0 | no |
| 047 | `RA-047-calculation-app` | calculation | `[cC][aA][lL][cC][uU][lL][aA][tT][iI][oO][nN]` | app | REAL-04 | 13 | no |
| 048 | `RA-048-calculation-lib` | calculation | `[cC][aA][lL][cC][uU][lL][aA][tT][iI][oO][nN]` | lib | REAL-04 | 0 | no |
| 049 | `RA-049-itr-app` | itr | `[iI][tT][rR]` | app | REAL-04 | 79 | no |
| 050 | `RA-050-itr-lib` | itr | `[iI][tT][rR]` | lib | REAL-04 | 0 | no |
| 051 | `RA-051-service-app` | service | `[sS][eE][rR][vV][iI][cC][eE]` | app | REAL-04 | 262 | yes |
| 052 | `RA-052-service-lib` | service | `[sS][eE][rR][vV][iI][cC][eE]` | lib | REAL-04 | 1 | no |
| 053 | `RA-053-microservice-app` | microservice | `[mM][iI][cC][rR][oO][sS][eE][rR][vV][iI][cC][eE]` | app | REAL-04 | 3 | no |
| 054 | `RA-054-microservice-lib` | microservice | `[mM][iI][cC][rR][oO][sS][eE][rR][vV][iI][cC][eE]` | lib | REAL-04 | 0 | no |
| 055 | `RA-055-fallback-app` | fallback | `[fF][aA][lL][lL][bB][aA][cC][kK]` | app | REAL-04 | 18 | no |
| 056 | `RA-056-fallback-lib` | fallback | `[fF][aA][lL][lL][bB][aA][cC][kK]` | lib | REAL-04 | 0 | no |
| 057 | `RA-057-ruby-app` | ruby | `[rR][uU][bB][yY]` | app | REAL-04 | 12 | no |
| 058 | `RA-058-ruby-lib` | ruby | `[rR][uU][bB][yY]` | lib | REAL-04 | 0 | no |
| 059 | `RA-059-calculator-app` | calculator | `[cC][aA][lL][cC][uU][lL][aA][tT][oO][rR]` | app | REAL-04 | 29 | no |
| 060 | `RA-060-calculator-lib` | calculator | `[cC][aA][lL][cC][uU][lL][aA][tT][oO][rR]` | lib | REAL-04 | 0 | no |
| 061 | `RA-061-ai-app` | ai | `[aA][iI]` | app | REAL-05 | 727 | yes |
| 062 | `RA-062-ai-lib` | ai | `[aA][iI]` | lib | REAL-05 | 24 | no |
| 063 | `RA-063-assistant-app` | assistant | `[aA][sS][sS][iI][sS][tT][aA][nN][tT]` | app | REAL-05 | 3 | no |
| 064 | `RA-064-assistant-lib` | assistant | `[aA][sS][sS][iI][sS][tT][aA][nN][tT]` | lib | REAL-05 | 0 | no |
| 065 | `RA-065-tool-app` | tool | `[tT][oO][oO][lL]` | app | REAL-05 | 48 | no |
| 066 | `RA-066-tool-lib` | tool | `[tT][oO][oO][lL]` | lib | REAL-05 | 0 | no |
| 067 | `RA-067-registry-app` | registry | `[rR][eE][gG][iI][sS][tT][rR][yY]` | app | REAL-05 | 14 | no |
| 068 | `RA-068-registry-lib` | registry | `[rR][eE][gG][iI][sS][tT][rR][yY]` | lib | REAL-05 | 0 | no |
| 069 | `RA-069-register-app` | register | `[rR][eE][gG][iI][sS][tT][eE][rR]` | app | REAL-05 | 6 | no |
| 070 | `RA-070-register-lib` | register | `[rR][eE][gG][iI][sS][tT][eE][rR]` | lib | REAL-05 | 0 | no |
| 071 | `RA-071-tools-app` | tools | `[tT][oO][oO][lL][sS]` | app | REAL-05 | 17 | no |
| 072 | `RA-072-tools-lib` | tools | `[tT][oO][oO][lL][sS]` | lib | REAL-05 | 0 | no |
| 073 | `RA-073-execution-app` | execution | `[eE][xX][eE][cC][uU][tT][iI][oO][nN]` | app | REAL-05 | 2 | no |
| 074 | `RA-074-execution-lib` | execution | `[eE][xX][eE][cC][uU][tT][iI][oO][nN]` | lib | REAL-05 | 0 | no |
| 075 | `RA-075-dispatch-app` | dispatch | `[dD][iI][sS][pP][aA][tT][cC][hH]` | app | REAL-05 | 12 | no |
| 076 | `RA-076-dispatch-lib` | dispatch | `[dD][iI][sS][pP][aA][tT][cC][hH]` | lib | REAL-05 | 0 | no |
| 077 | `RA-077-handler-app` | handler | `[hH][aA][nN][dD][lL][eE][rR]` | app | REAL-05 | 18 | no |
| 078 | `RA-078-handler-lib` | handler | `[hH][aA][nN][dD][lL][eE][rR]` | lib | REAL-05 | 0 | no |

## Parameters (identical for every call)

`file_type: rb`, `match_type: any`, `exact_match: false`, `exclude_tests: true`, `group_by_file: false`, `context_lines: 0`, `limit: 200`. No `offset`. No whole-root call.

## Calls per query (shared calls appear under each query)

- REAL-01: 12 calls
- REAL-02: 18 calls
- REAL-03: 18 calls
- REAL-04: 16 calls
- REAL-05: 18 calls
