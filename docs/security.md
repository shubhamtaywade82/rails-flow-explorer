# Security & Process Boundaries

1. **Sanitized Child Process Environment**:
   - `buildSanitizedEnv()` uses a strict allowlist of runtime variables (`PATH`, `HOME`, `RUBY_*`, `GEM_*`, `LANG`, etc.), forces `RAILS_ENV=development`, and strips variables matching `KEY`, `SECRET`, `TOKEN`, `PASSWORD`, `AUTH`, `CREDENTIAL`, or `DATABASE_URL`.
2. **No Arbitrary Execution**:
   - `ruby-console-mcp` is excluded by design. The UI and API expose read-only introspection and source slicing only.
3. **Repository-Root Containment**:
   - `readRepositorySource()` resolves symlinks with `fs.realpath()`, rejects relative traversal (`..`) and symlink escapes outside the registered repository root with HTTP `403`, and denies `.env*`, `.git/`, `config/credentials*`, `config/master.key`, `*.key`, and `*.pem`.
4. **Local Binding & Git-Ignored Cache**:
   - The server binds exclusively to `127.0.0.1` and persists SQLite indexes in `storage/cache/` (git-ignored).
