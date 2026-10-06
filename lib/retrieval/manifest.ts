import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { CORPUS_ADAPTERS } from "./corpus";
import { LICENCE_TIERS } from "./types";

/**
 * sources/manifest.json — the list of everything the corpus is allowed to
 * contain, and the licence each text carries.
 *
 * Ingest reads this first and refuses anything that is not in it. That is the
 * point: a book cannot end up in the corpus by being dropped in a folder,
 * only by somebody writing down what it is and what may be done with it.
 */

export const DEFAULT_MANIFEST_PATH = path.join("sources", "manifest.json");

const ManifestSourceSchema = z
  .object({
    /** Stable id. Used in citations, frontmatter and the golden set. */
    slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "slug must be kebab-case"),
    title: z.string().min(1),
    author: z.string().min(1).nullable().default(null),
    licence: z.enum(LICENCE_TIERS),
    year: z.number().int().min(-1500).max(2200).nullable().default(null),
    url: z.string().url().nullable().default(null),
    notes: z.string().nullable().default(null),
    /** A Bible translation. searchScripture() only ever reads these. */
    isScripture: z.boolean().default(false),
    /** `verses` is verse-per-line plain text; `prose` is everything else. */
    format: z.enum(["prose", "verses"]).default("prose"),
    /** Book name for a verse file that does not repeat it on every line. */
    book: z.string().nullable().default(null),
    /** File or directory holding the text, relative to sources/. */
    path: z.string().nullable().default(null),
    targetTokens: z.number().int().min(50).max(4000).nullable().default(null),
    overlapRatio: z.number().min(0).max(0.5).nullable().default(null),
    /**
     * Total words that may be quoted from this source in one answer. Required
     * in practice for `licensed`: with nothing recorded, nothing may be quoted.
     */
    quoteMaxWords: z.number().int().positive().nullable().default(null),
    /**
     * Where `npm run corpus:fetch` downloads the text from, and which adapter
     * cleans it. The adapter also checks the file's own rights statement
     * against `licence` and refuses a mismatch.
     */
    fetch: z
      .object({ adapter: z.enum(CORPUS_ADAPTERS), url: z.string().url() })
      .strict()
      .nullable()
      .default(null),
  })
  .strict()
  .superRefine((source, ctx) => {
    if (source.licence === "reference-only" && source.path) {
      ctx.addIssue({
        code: "custom",
        message: `${source.slug} is reference-only, so it must not name a file: in-copyright books are never ingested.`,
      });
    }
    if (source.isScripture && source.licence !== "public-domain") {
      ctx.addIssue({
        code: "custom",
        message: `${source.slug} is marked isScripture but is ${source.licence}. The live prayer route only reads public-domain scripture, so a copyrighted translation cannot be used here.`,
      });
    }
    if (source.licence === "reference-only" && source.fetch) {
      ctx.addIssue({
        code: "custom",
        message: `${source.slug} is reference-only, so it must not name a download: in-copyright books are never fetched.`,
      });
    }
    if (source.licence !== "reference-only" && !source.path) {
      ctx.addIssue({
        code: "custom",
        message: `${source.slug} has no path. Give it one, or mark it reference-only.`,
      });
    }
  });

export const ManifestSchema = z
  .object({ sources: z.array(ManifestSourceSchema).min(1) })
  .strict()
  .superRefine((manifest, ctx) => {
    const seen = new Set<string>();
    for (const source of manifest.sources) {
      if (seen.has(source.slug)) {
        ctx.addIssue({ code: "custom", message: `duplicate slug: ${source.slug}` });
      }
      seen.add(source.slug);
    }
  });

export type ManifestSource = z.infer<typeof ManifestSourceSchema>;
export type Manifest = z.infer<typeof ManifestSchema>;

export class ManifestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ManifestError";
  }
}

export function parseManifest(json: unknown): Manifest {
  const parsed = ManifestSchema.safeParse(json);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join(".") || "manifest"}: ${i.message}`);
    throw new ManifestError(`sources/manifest.json is not valid:\n${lines.join("\n")}`);
  }
  return parsed.data;
}

export function loadManifest(root = process.cwd()): Manifest {
  const file = path.join(root, DEFAULT_MANIFEST_PATH);
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch {
    throw new ManifestError(
      `No manifest at ${file}. Every source has to be described there before it can be ingested.`,
    );
  }
  try {
    return parseManifest(JSON.parse(raw));
  } catch (err) {
    if (err instanceof ManifestError) throw err;
    throw new ManifestError(`${file} is not valid JSON: ${(err as Error).message}`);
  }
}

/** Sources that hold text: everything except the in-copyright pointer list. */
export function ingestable(manifest: Manifest): ManifestSource[] {
  return manifest.sources.filter((s) => s.licence !== "reference-only");
}

/** In-copyright books, available to "further reading" as titles and nothing else. */
export function referenceOnly(manifest: Manifest): ManifestSource[] {
  return manifest.sources.filter((s) => s.licence === "reference-only");
}

/**
 * Which manifest entry owns a path on disk. Matching is by the `path` field,
 * so a file under `sources/web-bible/` belongs to the source whose path is
 * `web-bible`. Anything that matches nothing is refused by the caller.
 */
export function sourceForPath(manifest: Manifest, target: string, root = process.cwd()): ManifestSource | null {
  const sourcesDir = path.resolve(root, "sources");
  const absolute = path.resolve(root, target);
  let best: ManifestSource | null = null;
  let bestLength = -1;
  for (const source of manifest.sources) {
    if (!source.path) continue;
    const owned = path.resolve(sourcesDir, source.path);
    const isMatch = absolute === owned || absolute.startsWith(`${owned}${path.sep}`);
    if (isMatch && owned.length > bestLength) {
      best = source;
      bestLength = owned.length;
    }
  }
  return best;
}
