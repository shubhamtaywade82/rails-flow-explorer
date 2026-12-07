// Bundles the server and its workspace packages into one executable ESM file, the file the package ships.
// Only the MCP SDK and zod stay external: they are declared dependencies, pinned to the versions the bundle is tested
// with. The workspace packages are private to this repository, so they must be inlined, not declared.
import { build } from "esbuild";

await build({
  entryPoints: ["src/cli.ts"],
  outfile: "dist/rfe-mcp.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  external: ["@modelcontextprotocol/sdk", "@modelcontextprotocol/sdk/*", "zod"],
  logLevel: "warning",
});
