# 13. Executable identity

This section specifies what must be established about the software that executes before a run's evidence can be trusted, and how each thing is checked. The governing rule is that a declared version or a caller-provided hash is never sufficient proof.

## 13.1 Objects to establish

| ID | Object | Question it answers |
|---|---|---|
| E1 | The downloaded gem package (the `.gem` file) | Is this the release that was pinned? |
| E2 | The installed gem artefact (the files on disk) | Are the installed files the files of that release? |
| E3 | The loaded executable path | Is the file that runs the server the file that was measured? |
| E4 | The runtime (Ruby, RubyGems, Bundler, and the interpreter's binary) | Is the interpreter the pinned one? |
| E5 | The collector's version and code | Is the code that captured the evidence the released collector? |
| E6 | Dependencies (the lock file and each installed gem the server loads) | Is the dependency set the pinned set? |
| E7 | The environment (the allowlisted variables and the resolved executable paths) | Could the environment have changed what code runs? |
| E8 | The target checkout: the application under analysis (path, commit, tree state) | Is the analysed code the pinned commit, with a clean tree, at both measurement points? |

## 13.2 Current state (working tree)

- **E1.** A digest is declared in `real-base.mjs:12`. It is a repository-declared value, so it is not sufficient, and no check against the package is made on the live path.
- **E2 and E3.** Not measured on the live path.
- **E4.** Version strings are checked (`ruby_3_4_9`, `bundler_2_6_9` in `real-local-checks.mjs`). Binary identity is not.
- **E5.** The collector is not identified in any evidence.
- **E6.** `Gemfile` and `Gemfile.lock` are compared with the base (`gemfile_and_lock_match_base`). Per-gem digests are not measured.
- **E7.** An allowlist exists (`real-environment.mjs`). Its values are not recorded in evidence.

## 13.3 Verification of each object

### E1 The downloaded gem package

- The expected digest comes from the **release manifest**: a document listing, for each gem version, the digest of the `.gem` file. It is signed by the release authority, which is a different authority from the approval key, and its fingerprint is checked out of band (§09 D19).
- The package is obtained by the independent operator through a channel whose content is then checked against the digest. The channel is untrusted by design.
- Comparison: the SHA-256 digest of the `.gem` file equals the manifest's digest. Any difference refuses the run with `EXEC_PACKAGE_DIGEST`.
- The package's internal checksums (`checksums.yaml.gz`, which carries digests of `metadata.gz` and `data.tar.gz`) are checked for internal consistency. A package rebuilt by an attacker passes this check, so it is never sufficient alone.
- The download is a network operation. This design specifies it and does not perform it.

### E2 The installed gem artefact

- The verifier reads `data.tar.gz` from the verified package, in a scratch area, and builds the list of member paths, sizes, modes, link targets, and digests.
- The collector computes the same list over the installed files of the gem.
- Any extra file, missing file, or digest difference is `EXEC_INSTALL_MISMATCH`.
- Install-time generated files (for example, compiled native extensions) are allowed only when the release manifest lists them with pinned digests. Any other generated file is a mismatch. If the server gem has no native extensions in a given release, the exception list is empty, and the manifest must say so.

### E3 The loaded executable path

- The collector does not resolve the server through the operator's `PATH`. It uses absolute paths from the release manifest: the interpreter path and the gem's executable entry. A different resolved path is `EXEC_PATH_MISMATCH`.
- After spawn, the collector checks the running process. On Linux, the digest of `/proc/<pid>/exe` is compared with the pinned digest of the interpreter. `/proc` is trusted only on a host whose root of trust is outside the repository operator's control (§13.5).
- Ruby loads source through `$LOAD_PATH`. The collector measures the gem's installed tree (E2) before spawn and again immediately before sealing. A change in between is `EXEC_TREE_CHANGED`. The gem's `lib` tree is inside E2, so the `.rb` files it loads are covered. Other gems loaded by the server are covered by E6.
- Limitation: the measurement is taken at two points, not continuously. A file changed and restored between them is not detected. A continuous watch is possible but is not specified in v1.

### E4 The runtime

- The interpreter's own output reports the Ruby, RubyGems, and Bundler versions. The collector compares these with the manifest, and it also compares the interpreter's binary digest with the pinned value.
- A version string alone is not accepted, because it is a value the environment declares.

### E5 The collector's version and code identity

- The collector bundle's digest is compared with the manifest entry for its version. The manifest is signed by the release authority.
- The deployment image digest is recorded in the `open` entry. The independent operator's deployment must refuse images whose digest is not in the manifest. The verifier checks the manifest entry, and it cannot check the deployment mechanism itself. That is a stated limit.

### E6 Dependencies

- `Gemfile` and `Gemfile.lock` digests equal the pinned values.
- For each gem named in the lock, the installed tree digest (by the E2 method) equals the value in the release manifest for that lock. The manifest records the digest for each gem version in the lock.
- Bundler's `CHECKSUMS` section, where a lock has one, is compared, but only as internal consistency.

### E7 The environment

- The variable names are fixed by the allowlist in `real-environment.mjs`. The envelope records the list of names and a digest of the non-secret values. A variable outside the allowlist that is present is refused.
- Variables that change which code is loaded are refused unless the manifest names them with a pinned value: `RUBYOPT`, `RUBYLIB`, `GEM_PATH`, `GEM_HOME`, `BUNDLE_GEMFILE`, `LD_PRELOAD`, and `LD_LIBRARY_PATH`.
- The collector records the resolved absolute path of each executable it uses (`ruby`, `gem`, `bundle`, `rg`, `git`). Each path must equal the manifest's path.

### E8 The target checkout

- The target is the application that the server analyses. Its path, commit, and tree state are measured at `pre_spawn` and at `pre_seal`.
- The commit must equal the pinned base SHA in the release manifest (§03.7). The tree must be clean: no tracked change, and no untracked file under the analysed paths. The verifier compares the tree's file list and digests at the two points.
- A tree that changes between the two points is `EXEC_TREE_CHANGED`. A different commit, or a dirty tree at either point, is `EXEC_INSTALL_MISMATCH`.
- Limitation: the server reads files under the checkout while it runs. The measurement covers the files at two points, as E2 does (§13.5, item 1).

## 13.4 Evidence in the envelope

The envelope's `executable_identity` object (§03.3) carries the manifest version and digest, each measured digest with the time it was taken, the list of measured trees and their digests, and the `attestation_scope` value `execution_environment`. The per-file lists are stored as separate manifests, referenced by digest, so the envelope stays small.

## 13.5 Assumptions and limitations on an operator-controlled machine

If the measurement runs on a machine that the repository operator controls, each of the following is a residual. The design treats them as residuals and does not claim to remove them on that machine.

1. **Time of check to time of use.** The operator can change a file between measurement and execution and restore it before the next measurement.
2. **Measurement tool compromise.** The tools that compute digests and read `/proc` can be replaced. Their output is evidence only if the tools are themselves measured by an environment the operator does not control.
3. **Kernel and hypervisor integrity.** A compromised kernel can present false process and file views. The only defence is a root of trust outside the operator's control.
4. **Root privilege.** Root can change files, timestamps, and process metadata.
5. **Interpreter libraries.** The interpreter's digest does not cover its shared libraries unless they are also measured. Version 1 does not specify that measurement.
6. **Unpinned download channels.** A channel without a pinned digest can deliver a different package. A pinned digest makes the substitution detectable, but the pinned digest must itself be out of band.
7. **Install-time generated code.** Code generated at install time and absent from the manifest's exception list is detected only if the manifest omits it, which is a manifest error. The exception list is therefore a trust input.

**Consequence.** On an operator-controlled machine, executable identity establishes at most that the environment matched the pinned release at measurement time and was not changed between the two measurements. Under D1, the measurement runs on the independent operator's host, and the repository operator cannot change it. The residual then becomes the integrity of that host, its administrators, and its root of trust (§07.2, R2 and R4).

## 13.6 What this section does not establish

It does not establish that the gem's code is correct, that the server's answers are correct, or that the upstream release is free of defects. Those are residuals in §07.2.

## 13.7 Requirements for a future implementation

- The release manifest format is specified in §03.7, and it is signed by a release authority distinct from the approval key.
- The verification code for E1 to E8 is in the covered set and has its own tests (§08).
- The live path refuses to spawn when any check fails. There is no fallback to a looser check.
- Network steps, such as the E1 download, run as separate steps, each with its own authorisation.
