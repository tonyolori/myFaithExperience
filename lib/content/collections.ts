import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import { z } from "zod";

/**
 * Collections: content/collections/<slug>.md.
 *
 * A collection is where a set of materials comes from — a church, or one of
 * its ministries — and is how /learn groups them. A note or manual joins one
 * with `collection: <slug>`; the body of the collection file is shown above
 * its materials.
 */

const DEFAULT_DIR = path.join(process.cwd(), "content", "collections");

const FrontmatterSchema = z.object({
  title: z.string().trim().min(1, "a collection needs a title"),
  summary: z.string().trim().min(1).nullish(),
  website: z.string().url().nullish(),
});

export interface Collection {
  slug: string;
  title: string;
  summary: string | null;
  website: string | null;
  /** Markdown about the collection, possibly empty. */
  body: string;
}

export class CollectionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CollectionError";
  }
}

const cache = new Map<string, Collection[]>();

/** Every collection, by title. Files starting with `_` are skipped. */
export function getCollections(dir = DEFAULT_DIR): Collection[] {
  const cached = cache.get(dir);
  if (cached) return cached;
  const files = fs.existsSync(dir)
    ? fs.readdirSync(dir).filter((f) => /\.mdx?$/.test(f) && !f.startsWith("_")).sort()
    : [];
  const collections = files.map((file) => {
    const { data, content } = matter(fs.readFileSync(path.join(dir, file), "utf8"));
    const parsed = FrontmatterSchema.safeParse(data);
    if (!parsed.success) {
      const problems = parsed.error.issues.map((i) => `${i.path.join(".") || "frontmatter"}: ${i.message}`);
      throw new CollectionError(`content/collections/${file}: ${problems.join("; ")}`);
    }
    return {
      slug: file.replace(/\.mdx?$/, ""),
      title: parsed.data.title,
      summary: parsed.data.summary ?? null,
      website: parsed.data.website ?? null,
      body: content.trim(),
    };
  });
  collections.sort((a, b) => a.title.localeCompare(b.title));
  cache.set(dir, collections);
  return collections;
}

export function getCollection(slug: string, dir = DEFAULT_DIR): Collection | undefined {
  return getCollections(dir).find((c) => c.slug === slug);
}

export function clearCollectionsCache(): void {
  cache.clear();
}
