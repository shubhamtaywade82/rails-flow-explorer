# Security & Process Boundaries

1. **Sanitized Child Process Environment**:
   - `buildSanitizedEnv()` (`packages/mcp-adapters/src/envSanitizer.ts`) passes only exact-name runtime variables from its allowlist (`PATH`, `HOME`, `LANG`, `RUBY_ROOT`, `GEM_HOME`, `RBENV_ROOT`, and the others listed there). It forces `RAILS_ENV=development`, and it also drops any name matching `KEY`, `SECRET`, `TOKEN`, `PASSWORD`, `PASSWD`, `AUTH`, `CREDENTIAL`, or `DATABASE_URL`.
2. **No Arbitrary Execution**:
   - `ruby-console-mcp` is excluded by design. The UI and API expose read-only introspection and source slicing only.
3. **Repository-Root Containment**:
   - `readRepositorySource()` (`packages/core-services/src/sourceReader.ts`) resolves symlinks with `fs.realpath()`, rejects relative traversal (`..`), absolute paths and symlink escapes outside the registered repository root, and returns a 403-class refusal for them. The blocked-path patterns apply to both the requested path and the resolved path, so a link inside the repository cannot reach a blocked file. The blocked names include `.env*`, `.git/`, `.netrc`, `.pgpass`, `.npmrc`, `.ssh/`, `config/credentials*`, `config/database.yml`, `config/master.key`, SSH private keys (`id_rsa`, `id_dsa`, `id_ecdsa`, `id_ed25519`), `*.key`, `*.pem`, `*.p12`, `*.pfx`, and `*.sqlite`/`*.db`.
   - Known limits: a hard link inside the repository to a secret file has the same inode, so `realpath` cannot see it. A process that can replace a directory in the repository during a read could still redirect that read. The blocked list is a denylist, so a secret in an unlisted file is not caught.
4. **Local Binding & Git-Ignored Cache**:
   - The server binds exclusively to `127.0.0.1` and persists SQLite indexes in `storage/cache/` (git-ignored).
