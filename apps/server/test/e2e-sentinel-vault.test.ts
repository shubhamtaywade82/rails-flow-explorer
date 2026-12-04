import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { CacheStore } from "../src/services/cacheStore.js";

const SENTINEL_VAULT_PATH = "/home/nemesis/projects/developer-tools/sentinel-vault";

describe.skipIf(!existsSync(path.join(SENTINEL_VAULT_PATH, "config/routes.rb")))(
  "E2E: sentinel-vault via live rails-ai-context MCP",
  () => {
    let tempDir: string;
    let cache: CacheStore;

    beforeEach(async () => {
      tempDir = await mkdtemp(path.join(os.tmpdir(), "rfe-e2e-"));
      cache = new CacheStore(path.join(tempDir, "e2e.db"));
    });

    afterEach(async () => {
      cache.close();
      await rm(tempDir, { recursive: true, force: true });
    });

    it("indexes secret feature from sentinel-vault and serves verified source slices", async () => {
      const app = await buildApp({ cache });
      const session = await app.inject({ method: "GET", url: "/api/session" });
      const { token } = session.json() as { token: string };
      const auth = { "x-rfe-token": token };

      const reg = await app.inject({
        method: "POST",
        url: "/api/repos",
        headers: auth,
        payload: { path: SENTINEL_VAULT_PATH },
      });
      expect(reg.statusCode).toBe(201);
      const repo = reg.json() as { id: string; name: string };
      expect(repo.name).toBe("sentinel-vault");

      const graphRes = await app.inject({
        method: "GET",
        url: `/api/repos/${repo.id}/graph?q=secret&mode=feature_flow`,
        headers: auth,
      });
      expect(graphRes.statusCode).toBe(200);
      const body = graphRes.json() as {
        graph: {
          nodes: Array<{ id: string; file?: string; kind: string }>;
          edges: Array<{ source: string; target: string; kind: string; confidence: string }>;
        };
        sequenceSteps: Array<{ order: number }>;
      };

      const controller = body.graph.nodes.find((n) => n.id === "controller:Api::V1::SecretsController");
      expect(controller?.file).toBe("app/controllers/api/v1/secrets_controller.rb");

      const model = body.graph.nodes.find((n) => n.id === "model:VaultSecret");
      expect(model?.file).toBe("app/models/vault_secret.rb");

      const bindingModel = body.graph.nodes.find((n) => n.id === "model:ConnectionSecretBinding");
      expect(bindingModel?.file).toBe("app/models/connection_secret_binding.rb");

      const usagesController = body.graph.nodes.find(
        (n) => n.id === "controller:Api::V1::Secrets::UsagesController"
      );
      expect(usagesController?.file).toBe("app/controllers/api/v1/secrets/usages_controller.rb");

      const service = body.graph.nodes.find((n) => n.id === "service:Secrets::WriteVersion");
      expect(service?.file).toBe("app/services/secrets/write_version.rb");

      expect(
        body.graph.edges.some(
          (e) =>
            e.source === "controller:Api::V1::SecretsController" &&
            e.target === "service:Secrets::WriteVersion" &&
            e.kind === "calls"
        )
      ).toBe(true);
      expect(body.sequenceSteps.length).toBeGreaterThan(0);

      const srcOk = await app.inject({
        method: "GET",
        url: `/api/repos/${repo.id}/source?file=app/controllers/api/v1/secrets_controller.rb&startLine=1&endLine=15`,
        headers: auth,
      });
      expect(srcOk.statusCode).toBe(200);
      expect(srcOk.json().lines.length).toBeGreaterThan(5);

      const srcBlocked = await app.inject({
        method: "GET",
        url: `/api/repos/${repo.id}/source?file=.env`,
        headers: auth,
      });
      expect(srcBlocked.statusCode).toBe(403);

      await app.close();
    }, 30000);
  }
);
