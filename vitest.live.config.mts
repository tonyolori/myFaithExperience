import path from "node:path";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

/**
 * Live checks against the real model providers (tests/live). They cost
 * money and need keys, so they are not part of `npm test`; run them with
 * `npm run test:live` after changing the provider, the model or the voice
 * prompt. Keys come from the shell or from .env.local; without a key the
 * suite skips itself.
 */
export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname) },
  },
  test: {
    environment: "node",
    include: ["tests/live/**/*.test.ts"],
    env: loadEnv("", process.cwd(), ""),
    testTimeout: 90_000,
    fileParallelism: false,
  },
});
