import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readRepositoryText, SourceAccessError, tryReadRepositoryText } from "../src/sourceReader.js";

const LONG_FILE_LINES = 450;

describe("whole-file repository reads", () => {
  let base: string;
  let root: string;

  beforeAll(async () => {
    base = await mkdtemp(path.join(os.tmpdir(), "rfe-read-text-"));
    root = path.join(base, "repo");
    await mkdir(path.join(root, "app", "models"), { recursive: true });
    await mkdir(path.join(base, "outside"), { recursive: true });
    const long = Array.from({ length: LONG_FILE_LINES }, (_, i) => `# line ${i + 1}`).join("\n");
    await writeFile(path.join(root, "app", "models", "long.rb"), `${long}\nclass Last\nend\n`);
    await writeFile(path.join(root, ".env"), "SECRET_TOKEN=do-not-leak\n");
    await writeFile(path.join(base, "outside", "secret.rb"), "class Outside\nend\n");
    await symlink(path.join(base, "outside", "secret.rb"), path.join(root, "app", "models", "escape.rb"));
  });

  afterAll(async () => {
    await rm(base, { recursive: true, force: true });
  });

  it("returns the whole file, past the 400-line slice limit of readRepositorySource", async () => {
    const text = await readRepositoryText(root, "app/models/long.rb");
    expect(text.split("\n")).toHaveLength(LONG_FILE_LINES + 3);
    expect(text).toContain("class Last");
  });

  it("resolves a missing file to null for the line resolver", async () => {
    expect(await tryReadRepositoryText(root, "app/models/missing.rb")).toBeNull();
  });

  it("resolves a blocked secret file to null rather than returning its contents", async () => {
    expect(await tryReadRepositoryText(root, ".env")).toBeNull();
  });

  it("resolves a path that escapes the root to null", async () => {
    expect(await tryReadRepositoryText(root, "../outside/secret.rb")).toBeNull();
  });

  it("resolves a symlink that leaves the root to null", async () => {
    expect(await tryReadRepositoryText(root, "app/models/escape.rb")).toBeNull();
  });

  it("still throws the typed error from readRepositoryText, so callers can tell refusal from failure", async () => {
    await expect(readRepositoryText(root, ".env")).rejects.toBeInstanceOf(SourceAccessError);
  });
});
