import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:4310",
    },
  },
  // `vite preview` (the documented production-style run) proxies /api the same way as the dev server.
  preview: {
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:4310",
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: "./test/setup.ts",
  },
});
