import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Nothing outside lib/ai/providers/ may import a vendor SDK. ESLint enforces
 * the same rule (`no-restricted-imports` in eslint.config.mjs); this test
 * keeps the guarantee even when lint is skipped, and covers config files and
 * scripts that ESLint's Next preset may not.
 */
const ROOT = process.cwd();
const ALLOWED_DIR = path.join("lib", "ai", "providers");
const SKIP_DIRS = new Set(["node_modules", ".next", ".git", "out", "build", "test-results", "playwright-report", "supabase"]);
const EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".mts", ".cjs"]);
const VENDOR = /(?:from\s*|import\s*\(\s*|require\s*\(\s*)["'](?:openai|@anthropic-ai\/sdk)(?:\/[^"']*)?["']/;

function* walk(dir: string): Generator<string> {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) yield* walk(path.join(dir, entry.name));
    } else if (EXTENSIONS.has(path.extname(entry.name))) {
      yield path.join(dir, entry.name);
    }
  }
}

describe("vendor SDK imports", () => {
  it("appear only under lib/ai/providers/", () => {
    const offenders: string[] = [];
    let allowedHits = 0;
    for (const file of walk(ROOT)) {
      const rel = path.relative(ROOT, file);
      if (!VENDOR.test(fs.readFileSync(file, "utf8"))) continue;
      if (rel.startsWith(ALLOWED_DIR + path.sep)) allowedHits++;
      else offenders.push(rel);
    }
    expect(offenders).toEqual([]);
    // Sanity check that the scan actually sees the adapters.
    expect(allowedHits).toBeGreaterThanOrEqual(2);
  });
});
