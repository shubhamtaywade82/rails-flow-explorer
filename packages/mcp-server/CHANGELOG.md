# Changelog

## [0.4.0](https://github.com/shubhamtaywade82/rails-flow-explorer/compare/v0.3.0...v0.4.0) (2026-12-09)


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
