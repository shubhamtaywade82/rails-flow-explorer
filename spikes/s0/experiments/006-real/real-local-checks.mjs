// Local, network-free checks of the base checkout and the pinned toolchain. Pure apart from read-only local commands.
// No command here contacts a network: there is no gem fetch, no bundle install, and no server start. Every command runs with
// the allowlisted environment from real-environment.mjs. The network check that verifies the gem's archive hash lives in
// networkChecks, which is never called by the live path.
import { execFileSync } from 'node:child_process';
import { BASE } from './real-base.mjs';
import { liveServerEnv } from './real-environment.mjs';

export function run(cmd, args, cwd = BASE.checkout) {
  try {
    return { ok: true, out: execFileSync(cmd, args, { cwd, env: liveServerEnv(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() };
  } catch (err) {
    return { ok: false, out: `${err.stdout ?? ''}${err.stderr ?? ''}`.trim() };
  }
}

// Each value is true only when the check passes. The live path requires every value to be true.
export function localChecks() {
  const head = run('git', ['rev-parse', 'HEAD']).out;
  const status = run('git', ['status', '--porcelain', '--ignored']).out;
  const baseGemfile = run('git', ['show', `${BASE.sha}:Gemfile`]).out;
  const baseLock = run('git', ['show', `${BASE.sha}:Gemfile.lock`]).out;
  const curGemfile = run('git', ['show', 'HEAD:Gemfile']).out;
  const curLock = run('git', ['show', 'HEAD:Gemfile.lock']).out;
  const banner = run('git', ['grep', '-l', '-F', '-e', '[STATIC]', '-e', 'App boot failed', '--', '*.rb']);
  const installed = run('gem', ['list', '--local', BASE.gem]).out;
  return {
    base_head_is_sha: head === BASE.sha,
    checkout_clean_including_ignored_and_untracked: status === '',
    gemfile_and_lock_match_base: baseGemfile !== '' && baseGemfile === curGemfile && baseLock !== '' && baseLock === curLock,
    no_banner_text_in_tracked_rb: !banner.ok || banner.out === '',
    ruby_3_4_9: run('ruby', ['-v']).out.startsWith(`ruby ${BASE.ruby_version}`),
    bundler_2_6_9: run('bundle', ['-v']).out.includes(BASE.bundler_version),
    bundle_check: run('bundle', ['check']).ok,
    gem_5_39_1_installed_locally: installed.includes(`${BASE.gem} (${BASE.gem_version}`),
    rg_14_1_0: run('rg', ['--version']).out.startsWith('ripgrep 14.1.0'),
  };
}

// Network-dependent. Not called by the live path, the test suites or the local preflight. Only an explicit, separately
// authorised preflight with network access may call it.
export function networkChecks({ fetchDir }) {
  const fetched = run('gem', ['fetch', BASE.gem, '-v', BASE.gem_version], fetchDir);
  const sha = fetched.ok ? run('sha256sum', [`${fetchDir}/${BASE.gem}-${BASE.gem_version}.gem`]).out.split(' ')[0] : '';
  return { gem_archive_sha256_matches: sha === BASE.gem_sha256 };
}
