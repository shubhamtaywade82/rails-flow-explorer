# E-REAL ground-truth specification

**Status: DRAFT, for review.** The ground truth is the approved manifest, reproduced by a strict extractor. It is not edited here. The role annotation in section 5 is a **proposal** and has no effect until approved.

## 1. Source and derivation

- Source: `spikes/s0/ground-truth/expected-results.yml`, section `real_application_queries`. Read from the base commit, approved in review with amendments applied.
- Derived file: `real-ground-truth.json`, produced by `extract-real-ground-truth.mjs`. It records the manifest's sha256 and fails loudly on any structural surprise.
- Checks that pass: 5 queries in order REAL-01..05; 31 expected pairs; 29 unique files; per-query counts 9, 7, 3, 4, 8.
- Rule: the manifest is authoritative. The derived file is regenerated from it. Nothing in either is edited to make retrieval look better.

## 2. Environment facts (checked against the base commit, read-only)

- Base `6b5d0f762170e61644106ac940ed68b496eb6e68` exists in the local ExpensePro repository.
- All 29 unique expected files exist at the base, and every one of them is in the E-LEX in-scope rule.
- The base's in-scope universe (`app/` and `lib/`, non-test, E-LEX rule): **145 files**. This is the denominator for any precision-style reading of irrelevant candidates.
- The fixture branch differs from the base by 19 planted files (178 lines) under `app/` and `lib/`. None of the planted files is an expected implementation, but the fixture is not the base and must not be used.

## 3. Pair definition and denominators

- A **pair** is (query, expected file). There are **31 pairs**.
- A file that appears under two queries gives two pairs: `app/models/broker_credential.rb` (REAL-01, REAL-03) and `app/services/ai/tools/tax_handler.rb` (REAL-04, REAL-05). Each pair is scored under its own query.
- The approved recall denominator (31) counts pairs. The unique-file count (29) is reported for reference only.

## 4. Per-pair table (generated from the base oracle; no prediction)

The oracle columns are facts about the files at the base commit, from `git grep` with the tool's visibility rules. The prediction is kept separately (`real-prediction-base.json`, `planning-prediction-real.md`) and is not used for scoring or for any ground-truth entry.

| # | Query | Expected file | At base | Matching tokens (oracle) | Truncating matching tokens (oracle) |
|---|---|---|---|---|---|
| 1 | REAL-01 | `app/models/broker_credential.rb` | yes | broker, adapter, exchange | broker |
| 2 | REAL-01 | `app/services/broker_import_service.rb` | yes | broker, trade, import, investment, adapter, exchange | broker, trade |
| 3 | REAL-01 | `app/services/brokers/registry.rb` | yes | broker, adapter, exchange | broker |
| 4 | REAL-01 | `app/services/brokers/base_adapter.rb` | yes | broker, trade, import, adapter, exchange | broker, trade |
| 5 | REAL-01 | `app/services/brokers/dhanhq_adapter.rb` | yes | broker, trade, import, adapter, exchange | broker, trade |
| 6 | REAL-01 | `app/services/brokers/coindcx_adapter.rb` | yes | broker, trade, import, adapter, exchange | broker, trade |
| 7 | REAL-01 | `app/services/brokers/delta_exchange_adapter.rb` | yes | broker, trade, import, adapter, exchange | broker, trade |
| 8 | REAL-01 | `app/services/brokers/wazirx_adapter.rb` | yes | broker, trade, adapter, exchange | broker, trade |
| 9 | REAL-01 | `app/services/brokers/zerodha_adapter.rb` | yes | broker, trade, adapter, exchange | broker, trade |
| 10 | REAL-02 | `app/models/tax_document.rb` | yes | tax, document, upload, parse, extract, form, 16, ais, ocr | tax, ais |
| 11 | REAL-02 | `app/controllers/api/v1/tax_documents_controller.rb` | yes | tax, document, upload, extract, form, ocr | tax |
| 12 | REAL-02 | `app/jobs/ocr_processing_job.rb` | yes | tax, document, parse, extract, form, ais, ocr | tax, ais |
| 13 | REAL-02 | `app/services/document_parsers/base_parser.rb` | yes | document, parse, extract, ais, ocr | ais |
| 14 | REAL-02 | `app/services/document_parsers/form16_parser.rb` | yes | tax, document, parse, extract, form, 16, ocr | tax |
| 15 | REAL-02 | `app/services/document_parsers/ais_parser.rb` | yes | document, parse, ais | ais |
| 16 | REAL-02 | `app/services/ocr/ocr_service.rb` | yes | extract, ocr | none |
| 17 | REAL-03 | `app/services/dhan_token_service.rb` | yes | dhan, access, token, credential, refresh, current, user, broker | current, user, broker |
| 18 | REAL-03 | `app/models/broker_access_token.rb` | yes | dhan, access, token, current, user, broker | current, user, broker |
| 19 | REAL-03 | `app/models/broker_credential.rb` | yes | dhan, access, token, credential, refresh, current, user, broker | current, user, broker |
| 20 | REAL-04 | `app/controllers/api/v1/tax_controller.rb` | yes | tax, calculation, itr, service, microservice, ruby, calculator | tax, service |
| 21 | REAL-04 | `app/services/itr_client_service.rb` | yes | tax, calculation, itr, service, microservice, ruby, calculator | tax, service |
| 22 | REAL-04 | `app/services/tax_calculator_service.rb` | yes | tax, itr, service, calculator | tax, service |
| 23 | REAL-04 | `app/services/ai/tools/tax_handler.rb` | yes | tax, itr, service, fallback, ruby, calculator | tax, service |
| 24 | REAL-05 | `app/services/ai_chat_service.rb` | yes | ai, assistant, tool, registry, tools | ai |
| 25 | REAL-05 | `app/services/ai/tool_registry.rb` | yes | ai, tool, registry, tools | ai |
| 26 | REAL-05 | `app/services/ai/tool_executor.rb` | yes | ai, tool, tools, dispatch, handler | ai |
| 27 | REAL-05 | `app/services/ai/tools/core_handler.rb` | yes | ai, tool, tools, handler | ai |
| 28 | REAL-05 | `app/services/ai/tools/debt_handler.rb` | yes | ai, tool, tools, handler | ai |
| 29 | REAL-05 | `app/services/ai/tools/broker_handler.rb` | yes | ai, tool, tools, handler | ai |
| 30 | REAL-05 | `app/services/ai/tools/tax_handler.rb` | yes | ai, tool, tools, handler | ai |
| 31 | REAL-05 | `app/services/ai/tools/report_handler.rb` | yes | ai, tool, tools, handler | ai |

## 5. Capability roles (PROPOSED, not in effect)

The manifest gives one list per capability. It does not say which files play which role. Recall alone can be satisfied by a list that finds, for example, only the adapters and never the orchestration or the registry. The proposal below names the roles so that capability discovery can be read per role. It was drafted from file names and capability descriptions alone, before any run. It is not a ground-truth change, and it may be approved, amended or dropped.

| Query | Role | Member files (from the approved list) | Min. found for role |
|---|---|---|---|
| REAL-01 | import orchestration | `app/services/broker_import_service.rb` | 1 |
| REAL-01 | broker registry | `app/services/brokers/registry.rb` | 1 |
| REAL-01 | adapter contract | `app/services/brokers/base_adapter.rb` | 1 |
| REAL-01 | broker adapters | `dhanhq_adapter`, `coindcx_adapter`, `delta_exchange_adapter`, `wazirx_adapter`, `zerodha_adapter` | 1 of 5 |
| REAL-01 | credential model | `app/models/broker_credential.rb` | 1 |
| REAL-02 | upload and model | `app/models/tax_document.rb`, `app/controllers/api/v1/tax_documents_controller.rb` | 1 of 2 |
| REAL-02 | processing job | `app/jobs/ocr_processing_job.rb` | 1 |
| REAL-02 | parser contract | `app/services/document_parsers/base_parser.rb` | 1 |
| REAL-02 | parsers | `form16_parser.rb`, `ais_parser.rb` | 1 of 2 |
| REAL-02 | OCR service | `app/services/ocr/ocr_service.rb` | 1 |
| REAL-03 | token service | `app/services/dhan_token_service.rb` | 1 |
| REAL-03 | token model | `app/models/broker_access_token.rb` | 1 |
| REAL-03 | credential model | `app/models/broker_credential.rb` | 1 |
| REAL-04 | endpoint | `app/controllers/api/v1/tax_controller.rb` | 1 |
| REAL-04 | ITR client | `app/services/itr_client_service.rb` | 1 |
| REAL-04 | Ruby calculator (fallback) | `app/services/tax_calculator_service.rb` | 1 |
| REAL-04 | tool path with ITR and fallback | `app/services/ai/tools/tax_handler.rb` | 1 |
| REAL-05 | chat entry | `app/services/ai_chat_service.rb` | 1 |
| REAL-05 | tool registry | `app/services/ai/tool_registry.rb` | 1 |
| REAL-05 | executor and dispatch | `app/services/ai/tool_executor.rb` | 1 |
| REAL-05 | handlers | `core`, `debt`, `broker`, `tax`, `report` handlers under `app/services/ai/tools/` | 1 of 5 |

Proposed use: a role is covered when at least one of its member files is found in the query's top 30. Role coverage is reported per query and is informational until the reviewer decides otherwise. A role's member list is closed: no file outside the approved list counts toward it.

## 6. Rules that protect the ground truth

1. Not rewritten, reordered or re-scored after results are seen.
2. Test files are never members, even if a test mentions an expected file.
3. A file found only as an irrelevant candidate for one query does not count for another query's pair.
4. A file outside the approved list is an irrelevant candidate. It is reported, never added.
5. Any change to this document after the freeze requires a new version, with the reason recorded and a separate review.
