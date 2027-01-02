import { execFileSync } from "node:child_process";
import { access, chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runRubyCritic, type RubyCriticAnalysisOk } from "../src/rubyCritic/index.js";

/**
 * RubyCritic counts churn by running git inside the analyzed folder, which may arrive with its own `.git` directory.
 * Nothing that directory configures may start a program while RubyCritic reads the history.
 *
 * The stand-in runs the git commands RubyCritic 5.0.0 runs (source_control_systems/git.rb and git/churn.rb), from the
 * folder it runs them in, and reports the commits it saw as churn. +after+ adds commands a run must survive.
 */
function standIn(after = ""): string {
  return `#!/bin/sh
out="$5"
shift 5
root="$1"
while [ "$root" != "/" ] && [ ! -d "$root/.git" ]; do root=$(dirname "$root"); done
git branch >/dev/null 2>&1
[ "$root" != "/" ] && cd "$root"
commits=$(git log --all --date=iso --follow --format='format:date:%x09%ad' --name-status "\${1#"$root"/}" | grep -c '^date:')
git rev-parse --verify HEAD >/dev/null 2>&1
${after}
mkdir -p "$out"
printf '{"metadata":{"rubycritic":{"version":"5.0.0"}},"score":90,"analysed_modules":[{"name":"Order","path":"%s","smells":[],"churn":%s,"committed_at":null,"complexity":1,"duplication":0,"methods_count":1,"cost":0,"rating":"A"}]}' "$APP/models/order.rb" "$commits" > "$out/report.json"
`;
}

const SOURCE = Array.from({ length: 20 }, (_, i) => `# line ${i}`).join("\n") + "\n";

let root: string;
let repo: string;
let marker: string;
let program: string;

function git(cwd: string, args: string[], input?: string): string {
  const identity = ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false"];
  return execFileSync("git", ["-C", cwd, ...identity, ...args], {
    encoding: "utf8",
    stdio: ["pipe", "pipe", "ignore"],
    ...(input !== undefined ? { input } : {}),
  }).trim();
}

async function write(file: string, text: string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, text);
}

function commitAll(cwd: string): void {
  git(cwd, ["add", "-A"]);
  git(cwd, ["commit", "-qm", "change"]);
}

async function ran(): Promise<boolean> {
  return access(marker).then(() => true, () => false);
}

async function analyze(after = ""): Promise<RubyCriticAnalysisOk> {
  const executable = path.join(root, "rubycritic");
  await writeFile(executable, standIn(after).replace('"$APP/', `"${path.join(repo, "app")}/`), { mode: 0o755 });
  const result = await runRubyCritic({ repoRoot: repo, stateRoot: path.join(root, "state"), analyzedRevision: "rev", executable, timeoutMs: 20_000 });
  expect(result.status).toBe("ok");
  return result as RubyCriticAnalysisOk;
}

/** A commit that changes +file+ and carries a signature, which git verifies when the folder asks it to. */
async function signedCommit(cwd: string, file: string): Promise<void> {
  await write(path.join(cwd, file), `${SOURCE}# signed\n`);
  git(cwd, ["add", "-A"]);
  const tree = git(cwd, ["write-tree"]);
  const parent = git(cwd, ["rev-parse", "HEAD"]);
  const who = "t <t@example.com> 1767225600 +0000";
  const signature = "gpgsig -----BEGIN PGP SIGNATURE-----\n \n c3RhbmQtaW4=\n -----END PGP SIGNATURE-----";
  const body = `tree ${tree}\nparent ${parent}\nauthor ${who}\ncommitter ${who}\n${signature}\n\nsigned\n`;
  git(cwd, ["update-ref", "HEAD", git(cwd, ["hash-object", "-t", "commit", "-w", "--stdin"], body)]);
}

function verifySignaturesWithOwnProgram(cwd: string): void {
  git(cwd, ["config", "log.showSignature", "true"]);
  git(cwd, ["config", "gpg.program", program]);
}

/** Renames a file with an edit and then loses the old content, so that git has to fetch it to follow the rename. */
async function partialClone(url: string): Promise<void> {
  const blob = git(repo, ["rev-parse", "HEAD:app/models/order.rb"]);
  git(repo, ["mv", "app/models/order.rb", "app/models/bill.rb"]);
  await write(path.join(repo, "app/models/bill.rb"), `${SOURCE}# renamed\n`);
  commitAll(repo);
  await rm(path.join(repo, ".git/objects", blob.slice(0, 2), blob.slice(2)));
  git(repo, ["config", "core.repositoryformatversion", "1"]);
  git(repo, ["config", "extensions.partialClone", "origin"]);
  git(repo, ["config", "remote.origin.url", url]);
  git(repo, ["config", "remote.origin.promisor", "true"]);
}

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "rfe-churn-"));
  repo = path.join(root, "app-repo");
  marker = path.join(root, "ran");
  program = path.join(root, "program.sh");
  await writeFile(program, `#!/bin/sh\nprintf ran >> '${marker}'\nexit 1\n`);
  await chmod(program, 0o755);
  await write(path.join(repo, "app/models/order.rb"), SOURCE);
  git(root, ["init", "-q", repo]);
  commitAll(repo);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("RubyCritic reads history, not the checkout's git settings", () => {
  it("still counts the commits of an ordinary checkout", async () => {
    await write(path.join(repo, "app/models/order.rb"), `${SOURCE}# more\n`);
    commitAll(repo);
    expect((await analyze()).files[0]?.churn).toBe(2);
  });

  it("does not run the program named to verify signatures", async () => {
    await signedCommit(repo, "app/models/order.rb");
    verifySignaturesWithOwnProgram(repo);
    const result = await analyze();
    expect(await ran()).toBe(false);
    expect(result.files[0]?.churn).toBe(2);
  });

  it("does not run it for a repository nested in a target", async () => {
    const inner = path.join(repo, "app");
    git(root, ["init", "-q", inner]);
    commitAll(inner);
    await signedCommit(inner, "models/order.rb");
    verifySignaturesWithOwnProgram(inner);
    await analyze();
    expect(await ran()).toBe(false);
  });

  it("does not fetch a missing file over a command the checkout names", async () => {
    await partialClone("ssh://example.invalid/app.git");
    git(repo, ["config", "core.sshCommand", program]);
    await analyze();
    expect(await ran()).toBe(false);
  });

  it("does not fetch a missing file through an upload program the checkout names", async () => {
    await partialClone(path.join(root, "elsewhere"));
    git(repo, ["config", "remote.origin.uploadpack", program]);
    await analyze();
    expect(await ran()).toBe(false);
  });

  it("changes nothing in the checkout, whatever git command the tool tries", async () => {
    const file = path.join(repo, "app/models/order.rb");
    await write(file, "# not committed\n");
    await analyze("git stash >/dev/null 2>&1\ngit checkout -- . >/dev/null 2>&1");
    expect(await readFile(file, "utf8")).toBe("# not committed\n");
  });
});
