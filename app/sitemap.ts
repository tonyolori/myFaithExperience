import type { MetadataRoute } from "next";
import { getPrayers } from "@/lib/content/prayers";
import { getQuestions } from "@/lib/content/questions";
import { getNotes, noteChapters } from "@/lib/content/notes";
import { TOPICS } from "@/lib/content/topics";
import { SITE_URL } from "@/lib/seo/jsonld";

export default function sitemap(): MetadataRoute.Sitemap {
  const statics = ["", "/assessment", "/prayers", "/ask", "/learn", "/notes", "/resources", "/feedback"].map(
    (path) => ({
      url: `${SITE_URL}${path}`,
      changeFrequency: "weekly" as const,
      priority: path === "" ? 1 : 0.8,
    }),
  );
  const prayers = getPrayers().map((p) => ({
    url: `${SITE_URL}/prayers/${p.slug}`,
    changeFrequency: "monthly" as const,
    priority: 0.6,
  }));
  const topics = TOPICS.map((t) => ({
    url: `${SITE_URL}/prayers/topic/${t.slug}`,
    changeFrequency: "weekly" as const,
    priority: 0.7,
  }));
  const questions = getQuestions()
    .filter((q) => q.reviewed)
    .map((q) => ({
      url: `${SITE_URL}/ask/${q.slug}`,
      changeFrequency: "monthly" as const,
      priority: 0.6,
    }));
  const notes = getNotes().flatMap((n) =>
    (n.kind === "manual"
      ? [`/learn/${n.slug}`, ...noteChapters(n).map((c) => `/learn/${n.slug}/${c.slug}`)]
      : [`/notes/${n.slug}`]
    ).map((path) => ({ url: `${SITE_URL}${path}`, changeFrequency: "monthly" as const, priority: 0.5 })),
  );
  return [...statics, ...prayers, ...topics, ...questions, ...notes];
}
