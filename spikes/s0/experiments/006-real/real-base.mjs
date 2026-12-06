// The base checkout and the live server's pinned runtime identity. Pure data: no I/O.
// This is the single source for these constants. The base preflight and the live path both import it.
export const BASE = Object.freeze({
  checkout: '/home/user/checkouts/expense_pro-6b5d0f7',
  sha: '6b5d0f762170e61644106ac940ed68b496eb6e68',
  ruby_bin: '/opt/rbenv/versions/3.4.9/bin',
  ruby_version: '3.4.9',
  bundler_version: '2.6.9',
  bundle_path: '/opt/bundles/expense_pro-7529de0',   // verified for this lock: the base and the fixture share Gemfile and Gemfile.lock
  gem: 'rails-ai-context',
  gem_version: '5.39.1',
  gem_sha256: 'b758b670cb1736fab85b3b2c7b703a3c88aed8410c6293ec566953271dccf7f7',
  boot_timeout_seconds: '120',
  boot_wait_ms: 150000,
  call_timeout_ms: 120000,
});
