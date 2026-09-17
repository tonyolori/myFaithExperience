// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The rule the pipeline was built under: it asks for a tier, never a model,
 * and it reaches a vendor only through complete() in lib/ai. A model rename
 * or a provider switch should be an environment change, so nothing in here
 * may name a model or import an SDK.
 *
 * The embedding model is a separate thing and is named on purpose: it is not
 * a text-generation vendor, its identity has to be recorded per source so a
 * change is detectable, and lib/retrieval/embed.ts is its one registry.
 */
const ROOT = process.cwd();
const PIPELINE = ["lib/retrieval", "lib/authoring", "lib/eval", "scripts"];
const PROMPTS = ["content/voice/authoring-prompt.md", "evals/rubric.md"];

/** Concrete text-generation models, in any vendor's spelling. */
const MODEL_NAME = /\b(?:deepseek-(?:chat|reasoner|flash|v\d[a-z0-9-]*)|claude-(?:opus|sonnet|haiku)[a-z0-9.-]*|gpt-[0-9o][a-z0-9.-]*|o[1-4]-(?:mini|preview))\b/i;
const VENDOR_IMPORT = /(?:from\s*|import\s*\(\s*|require\s*\(\s*)["'](?:openai|@anthropic-ai\/sdk)(?:\/[^"']*)?["']/;

function* walk(dir: string): Generator<string> {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if ([".ts", ".mjs"].includes(path.extname(entry.name))) yield full;
  }
}

const files = PIPELINE.flatMap((dir) => [...walk(path.join(ROOT, dir))]);

describe("the pipeline's boundary with the model vendor", () => {
  it("covers every file in lib/retrieval, lib/authoring, lib/eval and scripts", () => {
    expect(files.length).toBeGreaterThan(10);
  });

  it("names no concrete generation model", () => {
    const offenders = files
      .map((file) => [path.relative(ROOT, file), fs.readFileSync(file, "utf8")] as const)
      .filter(([, source]) => MODEL_NAME.test(source))
      .map(([rel, source]) => `${rel}: ${MODEL_NAME.exec(source)?.[0]}`);
    expect(offenders).toEqual([]);
  });

  it("imports no vendor SDK", () => {
    const offenders = files
      .map((file) => path.relative(ROOT, file))
      .filter((rel) => VENDOR_IMPORT.test(fs.readFileSync(path.join(ROOT, rel), "utf8")));
    expect(offenders).toEqual([]);
  });

  it("asks for a tier wherever it asks for a completion", () => {
    for (const file of files) {
      const source = fs.readFileSync(file, "utf8");
      // Nested object arguments make a balanced-brace match more trouble
      // than it is worth: read a window after each call site instead.
      for (const match of source.matchAll(/\bcomplete\(\{/g)) {
        const window = source.slice(match.index, match.index + 800);
        expect(window, path.relative(ROOT, file)).toMatch(/tier:\s*"(?:fast|quality)"/);
      }
    }
  });

  it("asks the quality tier for drafts and the fast tier for the live route", () => {
    const authoring = fs.readFileSync(path.join(ROOT, "scripts/authoring.ts"), "utf8");
    const evals = fs.readFileSync(path.join(ROOT, "scripts/eval.ts"), "utf8");
    const prayer = fs.readFileSync(path.join(ROOT, "lib/prayer/generate.ts"), "utf8");
    expect(authoring).toMatch(/tier:\s*"quality"/);
    expect(evals).toMatch(/tier:\s*"quality"/);
    expect(prayer).toMatch(/tier:\s*"fast"/);
    expect(prayer).not.toMatch(/tier:\s*"quality"/);
  });

  it("keeps a model name out of the prompts too", () => {
    for (const file of PROMPTS) {
      expect(fs.readFileSync(path.join(ROOT, file), "utf8"), file).not.toMatch(MODEL_NAME);
    }
  });
});
