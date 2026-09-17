import path from "node:path";
import { defineConfig } from "vitest/config";

/**
 * Integration tests run against a real Supabase stack (local `supabase
 * start` or a preview project) and skip themselves when no credentials are
 * in the environment. See tests/integration/env.ts.
 */
export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname) },
  },
  test: {
    environment: "node",
    include: ["tests/integration/**/*.test.ts"],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
