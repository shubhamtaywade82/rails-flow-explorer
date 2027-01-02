# Changelog

## [1.1.0](https://github.com/shubhamtaywade82/rails-flow-explorer/compare/v1.0.0...v1.1.0) (2027-01-02)


### Features

* add Packwerk boundary checks to rails-flow-explorer (FEAT-021) ([eb8f4e5](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/eb8f4e512295d227485d4f68e66577e1083bedfc))


### Bug Fixes

* a checkout's git settings cannot start a program through RubyCritic ([#76](https://github.com/shubhamtaywade82/rails-flow-explorer/issues/76)) ([da7d9d6](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/da7d9d66a30437e3acf4ff6d149a0133135f7654))
* repository config cannot turn on Packwerk or choose its program ([#75](https://github.com/shubhamtaywade82/rails-flow-explorer/issues/75)) ([28e52f0](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/28e52f0582f10545c78e3ef0e9d7620f98509bc3))

## [1.0.0](https://github.com/shubhamtaywade82/rails-flow-explorer/compare/v0.12.1...v1.0.0) (2026-12-30)


### ⚠ BREAKING CHANGES

* *_path program keys in .rfe.yml are ignored, and rubocop_enabled, tests_enabled and zeitwerk_enabled in .rfe.yml no longer start those checks on their own.
* applications are no longer booted by default; set RFE_BOOT_APP=true for code you trust ([#72](https://github.com/shubhamtaywade82/rails-flow-explorer/issues/72))

### Features

* do not boot analyzed applications unless the operator asks ([#72](https://github.com/shubhamtaywade82/rails-flow-explorer/issues/72)) ([783e309](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/783e309bfa2d139f5a0bcefb7effee33ddfa1ddb))


### Bug Fixes

* a checkout's own git settings cannot start a program ([#70](https://github.com/shubhamtaywade82/rails-flow-explorer/issues/70)) ([6b1a1cb](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/6b1a1cbcfe3aac37e00727b70a675695f871b77d))
* repository config cannot choose programs or turn on code-running checks ([#69](https://github.com/shubhamtaywade82/rails-flow-explorer/issues/69)) ([db8851c](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/db8851c92f237ccd0094ad49ded77007f01b3d69))

## [0.12.1](https://github.com/shubhamtaywade82/rails-flow-explorer/compare/v0.12.0...v0.12.1) (2026-12-30)


### Bug Fixes

* raise timeout on slow scoped quality-gate test ([40e351a](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/40e351a106465baebcf148a947132382e90adce3))
* use static loadConfig import in verify-patch CLI ([580f523](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/580f5238af3434adfa6342f9dce15b0627a14dd5))

## [0.12.0](https://github.com/shubhamtaywade82/rails-flow-explorer/compare/v0.11.0...v0.12.0) (2026-12-29)


### Features

* add optional test, coverage and Rails checks providers (FEAT-018) ([#61](https://github.com/shubhamtaywade82/rails-flow-explorer/issues/61)) ([10b6cc3](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/10b6cc3daa24ebf26f0b754095638d6dd9c58bd5))
* add patch verification harness and closed agent loop (FEAT-020) ([#63](https://github.com/shubhamtaywade82/rails-flow-explorer/issues/63)) ([11564bf](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/11564bff08552c553b2949c49393baae26b02f70))
* add quality gate ratchet, agent stop hook and CI enforcement (FEAT-019) ([#62](https://github.com/shubhamtaywade82/rails-flow-explorer/issues/62)) ([4e13cd7](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/4e13cd72ba97872a5a63d015396c15fcd7e5e680))
* optional RuboCop, Brakeman and bundler-audit quality providers (FEAT-017) ([#60](https://github.com/shubhamtaywade82/rails-flow-explorer/issues/60)) ([905b61c](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/905b61ca9dbda2211d2248f3725e9f297140de13))

## [0.11.0](https://github.com/shubhamtaywade82/rails-flow-explorer/compare/v0.10.0...v0.11.0) (2026-12-29)


### Features

* add optional RubyCritic quality analysis provider ([0119e83](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/0119e8391c67dea7fe8e24ccfd054d3dad877edc))
* add optional RubyCritic quality analysis provider (FEAT-016) ([fda767d](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/fda767d5de610c8644a420f46be6cac34a3d5934))

## [0.10.0](https://github.com/shubhamtaywade82/rails-flow-explorer/compare/v0.9.0...v0.10.0) (2026-12-27)


### Features

* **core-services:** mark the callers that the source check added ([#55](https://github.com/shubhamtaywade82/rails-flow-explorer/issues/55)) ([b615621](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/b615621135c7efe8e0c746c89a2d4a14e415f994))


### Bug Fixes

* **core-services:** full changed impact covers POROs and follows indirect callers ([#54](https://github.com/shubhamtaywade82/rails-flow-explorer/issues/54)) ([26710ab](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/26710ab64e80e6ff4e51403a5134be19de64b9be))

## [0.9.0](https://github.com/shubhamtaywade82/rails-flow-explorer/compare/v0.8.0...v0.9.0) (2026-12-27)


### Features

* **quality:** scope the gate to changed files and add baselines ([e3cdf49](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/e3cdf490c69064e1b7fce2325a39be2dea24fe28))
* **quality:** scope the gate to changed files and add baselines ([106084e](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/106084e7686a54626a5c98d01c39ef0473103f2b))

## [0.8.0](https://github.com/shubhamtaywade82/rails-flow-explorer/compare/v0.7.1...v0.8.0) (2026-12-27)


### Features

* **mcp:** answer a change from the Ruby source alone, in about a second ([#48](https://github.com/shubhamtaywade82/rails-flow-explorer/issues/48)) ([a49ad3d](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/a49ad3d843ada59bc684d30cc3bfa678fe785203))

## [0.7.1](https://github.com/shubhamtaywade82/rails-flow-explorer/compare/v0.7.0...v0.7.1) (2026-12-27)


### Bug Fixes

* **core:** edits to an untracked Ruby, template or YAML file change the revision, so an old graph is no longer shown as current ([#43](https://github.com/shubhamtaywade82/rails-flow-explorer/issues/43)) ([2a214b5](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/2a214b52114eb664f7fec8ea97b0904de5041963))
* **core:** a Ruby scan that exits early no longer ends the server ([#43](https://github.com/shubhamtaywade82/rails-flow-explorer/issues/43)) ([c8a01b0](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/c8a01b08aef9465bbe3d6adefdc6e5ab26ff7c4b))
* **core:** the revision sees every change, whatever the size of the diff; cached graphs of checkouts with uncommitted work are rebuilt once after the upgrade ([#44](https://github.com/shubhamtaywade82/rails-flow-explorer/issues/44)) ([a77ffd9](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/a77ffd9a07ea7ed44d5ceba126f3f2ce44f42b7c))
* **core:** a checkout git refuses to read is never served from the cache, and graph answers say why git could not read it ([#45](https://github.com/shubhamtaywade82/rails-flow-explorer/issues/45)) ([b115006](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/b11500626d7192580cf525201552e7720b56b77c))
* **mcp:** flag registered repositories whose directory no longer exists ([#41](https://github.com/shubhamtaywade82/rails-flow-explorer/issues/41)) ([2ee5242](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/2ee524276e8c1c32b1c1704ff2d26a0179cbabdc))
* **mcp:** a tool call with more than 100,000 values is refused before validation, so it can't use up the server's memory ([GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5)). zod moves to 4.6.7, but its `zod/v3` entry, which rfe-mcp uses, still has the behaviour itself: the limit is what keeps it out of reach ([#46](https://github.com/shubhamtaywade82/rails-flow-explorer/issues/46)) ([095aa27](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/095aa279eb15f14f1e68c83ab01acdef8f506287))

## [0.7.0](https://github.com/shubhamtaywade82/rails-flow-explorer/compare/v0.6.0...v0.7.0) (2026-12-26)


### Features

* **rfe:** add graph-based dependency-inversion (DIP) checks to SOLID audit ([a027d3a](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/a027d3ae51434ed103b92fa3e72aea01bf4378f3))
* **rfe:** add Prism graph builder for standalone Ruby gems and apps (Phase 3.2-3.3) ([c4d9524](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/c4d952486ec54f17bb84d788a43459ed123eaa1a))
* **rfe:** add quality analysis platform — complexity, dead code, cycles, SOLID, design patterns ([a8fb560](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/a8fb56035885e228c94562e9da9945d765360e37))
* **rfe:** add quality gate tool and config loader (Phase 4.1-4.2) ([84562e5](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/84562e5f0a90fdf6ccfe9e313acc5708cc7cafc0))
* **rfe:** add test quality analysis, quality gate CLI, and SARIF action (Phase 4.3-5) ([6b427e3](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/6b427e32f9fd691db6c166acd4adf4429399f8c6))
* **rfe:** complete quality tool filters, summary output, and PR comments ([09a5a27](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/09a5a270104ff6ff7b6e315bf0dcc1ca43fa54e7))
* **rfe:** harden quality findings with exclusions, line evidence, and multi-signal patterns ([dc987ff](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/dc987ff27971df882618b4e5104854ae3f99e150))
* **rfe:** quality analysis platform — metrics, SOLID/patterns, standalone Ruby, quality gate/SARIF, test quality ([1c6f724](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/1c6f7244ea062f961678593ababe1186a5789aaf))

## [0.6.0](https://github.com/shubhamtaywade82/rails-flow-explorer/compare/v0.5.0...v0.6.0) (2026-12-24)


### Features

* **rfe:** retry alternate endpoint-derived queries in rfe_find_path ([ed39a09](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/ed39a0948fdceb067765fd13760b0d0e51776561))

## [0.5.0](https://github.com/shubhamtaywade82/rails-flow-explorer/compare/v0.4.0...v0.5.0) (2026-12-24)


### Features

* **rfe:** add refresh support to impact and changed-impact analysis ([4899da9](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/4899da9046b12c4cca4f7cd8afa594db25842a8a))
* **rfe:** add refresh support to rfe_search_feature ([9ebccdf](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/9ebccdf31392f13e57269a10678d7dbf0072af72))
* **rfe:** add refresh support to source, symbol, path, and edge tools ([a41d354](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/a41d3545e439b04c9d113d449f9f35115722a4e8))
* **rfe:** add rfe_get_repository for single-repo freshness details ([8612af0](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/8612af0ac72c569226091610e3d83f4ab5c629df))
* **rfe:** add stale-revision notes to search, symbol, source, path, and edge tools ([3c31287](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/3c312875a13b5d8230cb3eeb69e5f37fae0252d7))
* **rfe:** allow forcing a fresh graph build in rfe_get_feature_graph ([34e4d15](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/34e4d1593a371bddf95a5fd0fc6fffab9c71419e))
* **rfe:** filter rfe_search_feature results by node kind ([f1b3e28](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/f1b3e280ebce936506033ea2333f0314615ded00))
* **rfe:** make query optional and unify symbol/focus aliases in MCP tools ([1cb155e](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/1cb155ecd0087283bffbeb38798f10e6b0e50074))
* **rfe:** report repository refresh in feature graph and impact analysis ([deac001](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/deac001f47d60cf4791a4f0da2ee3d477552533d))
* **rfe:** resolve rfe_explain_edge by endpoints and kind ([ad27d3d](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/ad27d3d39e1df5fa4d71dfcf11ee1539767b89b7))
* **rfe:** resolve rfe_find_path endpoints from labels ([714ae3c](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/714ae3c2fa4a1c21eed1f25d0e85324edc84d64f))
* **rfe:** resolve rfe_get_source file and lines from a symbol ([72d80a2](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/72d80a27db39c98c3a60f76ee5d0e3b065be58df))
* **rfe:** resolve rfe_impact_analysis focus from labels ([e771a01](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/e771a01b1c1c5eaa03b3c00345e7ea510bf4e8f6))

## [0.4.0](https://github.com/shubhamtaywade82/rails-flow-explorer/compare/v0.3.0...v0.4.0) (2026-12-17)


### Features

* **core-services:** add optional YARD docstring evidence (RFE_YARD) ([#23](https://github.com/shubhamtaywade82/rails-flow-explorer/issues/23)) ([f018781](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/f0187816b2d9068bf0bae89405d88bb6d701c3ab))
* **core,mcp:** expose repository freshness in rfe_health and dirty-tree provenance notes (FEAT-014) ([#27](https://github.com/shubhamtaywade82/rails-flow-explorer/issues/27)) ([07efe2c](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/07efe2c36736e08c53adf450e046276240dcee9b))


### Bug Fixes

* **release,core,mcp:** repair release-please/publish workflows, enable SQLite WAL, and add caller_verification health ([#26](https://github.com/shubhamtaywade82/rails-flow-explorer/issues/26)) ([ce46367](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/ce46367df37e4af47f5e0ed90cc2aa2084c67c28))

## [0.3.0](https://github.com/shubhamtaywade82/rails-flow-explorer/compare/v0.2.0...v0.3.0) (2026-12-08)


### Features

* **core-services:** enhance changed impact analysis with Rails class resolution and graph unioning ([95d50c8](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/95d50c8ea3221864a602d11e842f5670eada1d64))

## [0.2.0](https://github.com/shubhamtaywade82/rails-flow-explorer/compare/v0.1.0...v0.2.0) (2026-12-08)


### Features

* **FEAT-006,FEAT-007:** add parser/integrity/MCP reliability, race guards, core-services, and rfe-mcp server ([55d60f7](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/55d60f7c54031ddbca4cc5040cb28bd3927453ab))
* **FEAT-008:** add versioned MCP envelope and capability/health tools ([41a0f35](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/41a0f352246cdf4a18722785e6f74d8ce3c94f88))
* **FEAT-009:** bound MCP tool responses to cut token use ([#3](https://github.com/shubhamtaywade82/rails-flow-explorer/issues/3)) ([bfbb240](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/bfbb2400b7155ae0e12d3d0361b6072e8cb5c768))
* **mcp-server:** installable RFE MCP server with versioned provenance ([#9](https://github.com/shubhamtaywade82/rails-flow-explorer/issues/9)) ([3f6570c](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/3f6570c58dd5dab8102a221528612e84d62bb394))
* **mcp-server:** publish the MCP server as rfe-mcp, one bundled file ([#10](https://github.com/shubhamtaywade82/rails-flow-explorer/issues/10)) ([fa7848c](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/fa7848cb6efba1c427d7d17116470b27e947b41d))
* **publish:** ready rfe-mcp for npm, with a guarded installer and a prism preflight ([#16](https://github.com/shubhamtaywade82/rails-flow-explorer/issues/16)) ([7e080aa](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/7e080aa408befda4b3d11de69803572f8e6de6ec))
* **release:** add rfe-mcp release automation, dynamic version sync, and multi-host docs (FEAT-012) ([4af3253](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/4af3253e28983e09e05d13c5a5cd839bb5cc30ce))
* verify RFE impact callers against source and measure caller precision ([#13](https://github.com/shubhamtaywade82/rails-flow-explorer/issues/13)) ([36e8cdd](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/36e8cdda37d320ced66ee86d8d989def1619dbf9))


### Bug Fixes

* **BUG-001:** report mixin includes as consumers, not callers ([c4eb7bb](https://github.com/shubhamtaywade82/rails-flow-explorer/commit/c4eb7bb657bdfe550c669da68280190018a6b2a0))
