import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readRepositorySource, SourceAccessError } from "../src/sourceReader.js";

// Fixture layout: a Rails-shaped root, a sibling directory outside the root, and links of each kind.
// Sentinel strings let the tests assert that secret content never reaches a response.
const SECRET_ENV = "SECRET_TOKEN=do-not-leak";
const SECRET_KEY = "MASTER-KEY-MATERIAL";
const SECRET_DB = "DB-PASSWORD-SENTINEL";
const SECRET_SSH = "SSH-PRIVATE-KEY-SENTINEL";
const SECRET_NETRC = "NETRC-PASSWORD-SENTINEL";
const SECRET_PGPASS = "PGPASS-PASSWORD-SENTINEL";
const SECRET_OUTSIDE = "OUTSIDE-SECRET";

describe("readRepositorySource containment", () => {
  let base: string;
  let root: string;

  beforeAll(async () => {
    base = await mkdtemp(path.join(os.tmpdir(), "rfe-source-reader-"));
    root = path.join(base, "repo");
    await mkdir(path.join(root, "config"), { recursive: true });
    await mkdir(path.join(root, "app", "models"), { recursive: true });
    await mkdir(path.join(root, ".git"), { recursive: true });
    await mkdir(path.join(base, "outside"), { recursive: true });
    await writeFile(path.join(root, "config", "routes.rb"), "Rails.application.routes.draw {}\n");
    await writeFile(path.join(root, "app", "models", "user.rb"), "class User < ApplicationRecord\nend\n");
    await writeFile(path.join(root, ".env"), `${SECRET_ENV}\n`);
    await writeFile(path.join(root, "config", "master.key"), `${SECRET_KEY}\n`);
    await writeFile(path.join(root, "config", "database.yml"), `${SECRET_DB}\n`);
    await writeFile(path.join(root, "id_rsa"), `${SECRET_SSH}\n`);
    await writeFile(path.join(root, ".netrc"), `${SECRET_NETRC}\n`);
    await writeFile(path.join(root, ".pgpass"), `${SECRET_PGPASS}\n`);
    await writeFile(path.join(root, ".git", "config"), "[remote \"origin\"]\n");
    await writeFile(path.join(base, "outside", "secret.txt"), `${SECRET_OUTSIDE}\n`);
    await symlink("../../config/routes.rb", path.join(root, "app", "models", "routes_alias.rb"));
    await symlink("../../config/master.key", path.join(root, "app", "models", "leak.rb"));
    await symlink("../../.env", path.join(root, "app", "models", "env_alias.txt"));
    await symlink("../../.git/config", path.join(root, "app", "models", "git_alias.txt"));
    await symlink("../../config/database.yml", path.join(root, "app", "models", "db_alias.yml"));
    await symlink(path.join(base, "outside", "secret.txt"), path.join(root, "app", "models", "escape.rb"));
    await symlink("../../../outside/secret.txt", path.join(root, "app", "models", "rel_escape.rb"));
  });

  afterAll(async () => {
    await rm(base, { recursive: true, force: true });
  });

  async function refusal(file: string): Promise<SourceAccessError> {
    try {
      await readRepositorySource(root, file);
    } catch (error) {
      if (error instanceof SourceAccessError) return error;
      throw error;
    }
    throw new Error(`expected ${file} to be refused`);
  }

  it("returns an ordinary file inside the root", async () => {
    const slice = await readRepositorySource(root, "app/models/user.rb");
    expect(slice.file).toBe("app/models/user.rb");
    expect(slice.lines[0]?.content).toBe("class User < ApplicationRecord");
  });

  it("returns a link inside the root that points at an ordinary file", async () => {
    const slice = await readRepositorySource(root, "app/models/routes_alias.rb");
    expect(slice.lines[0]?.content).toBe("Rails.application.routes.draw {}");
  });

  it("refuses a blocked file requested directly", async () => {
    const error = await refusal(".env");
    expect(error.statusCode).toBe(403);
    expect(error.message).toBe("Blocked sensitive file: .env");
  });

  it("refuses a link inside the root that points at a key file", async () => {
    const error = await refusal("app/models/leak.rb");
    expect(error.statusCode).toBe(403);
    expect(error.message).not.toContain("master.key");
  });

  it("refuses a link inside the root that points at .env", async () => {
    const error = await refusal("app/models/env_alias.txt");
    expect(error.statusCode).toBe(403);
    expect(error.message).not.toContain(".env");
  });

  it("refuses config/database.yml, which commonly holds credentials", async () => {
    const error = await refusal("config/database.yml");
    expect(error.statusCode).toBe(403);
    expect(error.message).toBe("Blocked sensitive file: config/database.yml");
  });

  it("refuses a link inside the root that points at config/database.yml", async () => {
    const error = await refusal("app/models/db_alias.yml");
    expect(error.statusCode).toBe(403);
    expect(error.message).not.toContain("database.yml");
  });

  it.each([
    ["id_rsa", SECRET_SSH],
    [".netrc", SECRET_NETRC],
    [".pgpass", SECRET_PGPASS],
  ])("refuses a credential file requested directly: %s", async (file, secret) => {
    const error = await refusal(file);
    expect(error.statusCode).toBe(403);
    expect(error.message).not.toContain(secret);
  });

  it("refuses a link inside the root that points at an SSH key", async () => {
    await symlink("../../id_rsa", path.join(root, "app", "models", "key_alias.txt"));
    const error = await refusal("app/models/key_alias.txt");
    expect(error.statusCode).toBe(403);
    expect(error.message).not.toContain(SECRET_SSH);
  });

  it("refuses a link inside the root that points into .git", async () => {
    const error = await refusal("app/models/git_alias.txt");
    expect(error.statusCode).toBe(403);
  });

  it("refuses a link whose absolute target is outside the root", async () => {
    const error = await refusal("app/models/escape.rb");
    expect(error.statusCode).toBe(403);
    expect(error.message).toBe("Path escapes repository root: app/models/escape.rb");
  });

  it("refuses a link whose relative target climbs out of the root", async () => {
    const error = await refusal("app/models/rel_escape.rb");
    expect(error.statusCode).toBe(403);
    expect(error.message).toBe("Path escapes repository root: app/models/rel_escape.rb");
  });

  it("refuses traversal and absolute request paths before touching the disk", async () => {
    expect((await refusal("../outside/secret.txt")).message).toBe("Forbidden path: ../outside/secret.txt");
    expect((await refusal("/etc/hostname")).message).toBe("Forbidden path: /etc/hostname");
  });

  it("never returns the secret sentinels for any refused path", async () => {
    const requests = [".env", "config/master.key", "app/models/leak.rb", "app/models/env_alias.txt"];
    for (const file of requests) {
      const error = await refusal(file);
      for (const sentinel of [SECRET_ENV, SECRET_KEY, SECRET_OUTSIDE]) {
        expect(error.message).not.toContain(sentinel);
      }
    }
  });
});
