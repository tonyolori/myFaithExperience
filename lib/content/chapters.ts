import { headingId, parseMarkdown } from "./markdown";

/**
 * A manual, read as chapters.
 *
 * A 25,000-word manual on one page is something to search, not something to
 * learn from, so /learn shows it a chapter at a time. The chapters are the
 * manual's own: when it has "Chapter 1: …" headings, those start chapters and
 * everything before the first is the introduction (other level-two headings,
 * like "His deity" inside chapter 6, stay sections of their chapter). A
 * manual with no "Chapter" headings is split at every level-two heading.
 */

export interface Section {
  title: string;
  /** The anchor the heading renders with on its chapter page. */
  id: string;
  level: 2 | 3 | 4;
}

export interface Chapter {
  slug: string;
  /** 1-based position, for "Chapter 3 of 8". */
  number: number;
  title: string;
  /** The chapter's Markdown, without its own heading. */
  body: string;
  /** Headings inside the chapter, in order. */
  sections: Section[];
  words: number;
  /** Minutes at a steady 200 words a minute, at least one. */
  minutes: number;
}

const CHAPTER_HEADING = /^chapter\s+(\d+|[ivxlc]+)\b/i;

interface RawChapter {
  title: string;
  lines: string[];
}

export function chaptersOf(markdown: string): Chapter[] {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const level2 = (line: string) => /^##\s+/.exec(line) && !/^###/.test(line);
  const title = (line: string) => line.replace(/^#+\s+/, "").replace(/\s*#*\s*$/, "").trim();
  const hasChapters = lines.some((line) => level2(line) && CHAPTER_HEADING.test(title(line)));
  const startsChapter = (line: string) => Boolean(level2(line)) && (!hasChapters || CHAPTER_HEADING.test(title(line)));

  const raw: RawChapter[] = [];
  let current: RawChapter | null = null;
  for (const line of lines) {
    if (startsChapter(line)) {
      current = { title: title(line), lines: [] };
      raw.push(current);
      continue;
    }
    if (!current) {
      // Before the first chapter: the introduction, named by its first heading.
      const opening = level2(line) ? title(line) : "Introduction";
      if (!line.trim()) continue;
      current = { title: opening, lines: level2(line) ? [] : [line] };
      raw.push(current);
      continue;
    }
    current.lines.push(line);
  }

  const used = new Map<string, number>();
  return raw
    .map((chapter) => ({ ...chapter, body: chapter.lines.join("\n").trim() }))
    .filter((chapter) => chapter.body)
    .map((chapter, i) => {
      const base = headingId(chapter.title);
      const seen = used.get(base) ?? 0;
      used.set(base, seen + 1);
      const sections = parseMarkdown(chapter.body).flatMap((block) =>
        block.kind === "heading" ? [{ title: block.text, id: block.id, level: block.level }] : [],
      );
      const words = chapter.body.split(/\s+/).filter((w) => /\p{L}/u.test(w)).length;
      return {
        slug: seen ? `${base}-${seen + 1}` : base,
        number: i + 1,
        title: chapter.title,
        body: chapter.body,
        sections,
        words,
        minutes: Math.max(1, Math.round(words / 200)),
      };
    });
}

/**
 * Where a cited passage lives: the chapter holding the heading it was found
 * under, and that heading's anchor. Ingest records the heading text a chunk
 * opens under, which is either a chapter title or a section inside one.
 */
export function locateSection(
  chapters: Chapter[],
  heading: string | null,
): { chapter: Chapter; anchor: string | null } | null {
  if (!chapters.length) return null;
  if (!heading) return { chapter: chapters[0], anchor: null };
  for (const chapter of chapters) {
    if (chapter.title === heading) return { chapter, anchor: null };
    const section = chapter.sections.find((s) => s.title === heading);
    if (section) return { chapter, anchor: section.id };
  }
  return null;
}
