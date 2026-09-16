import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";

export interface Prayer {
  slug: string;
  title: string;
  topics: string[];
  reference: string;
  excerpt: string;
  body: string;
}

const PRAYERS_DIR = path.join(process.cwd(), "content", "prayers");

let cache: Prayer[] | null = null;

/** All prayers from content/prayers/*.mdx, sorted by filename. */
export function getPrayers(): Prayer[] {
  if (cache) return cache;
  const files = fs
    .readdirSync(PRAYERS_DIR)
    .filter((f) => f.endsWith(".mdx"))
    .sort();
  cache = files.map((file) => {
    const raw = fs.readFileSync(path.join(PRAYERS_DIR, file), "utf8");
    const { data, content } = matter(raw);
    return {
      slug: file.replace(/\.mdx$/, ""),
      title: String(data.title ?? ""),
      topics: (data.topics ?? []) as string[],
      reference: String(data.reference ?? ""),
      excerpt: String(data.excerpt ?? ""),
      body: content.trim(),
    };
  });
  return cache;
}

export function getPrayer(slug: string): Prayer | undefined {
  return getPrayers().find((p) => p.slug === slug);
}

export function getPrayersByTopic(topic: string): Prayer[] {
  return getPrayers().filter((p) => p.topics.includes(topic));
}
