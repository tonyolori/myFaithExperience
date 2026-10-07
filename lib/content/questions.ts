import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import { z } from "zod";
import { loadManifest } from "@/lib/retrieval/manifest";
import { NOTES_SOURCE_SLUG, type Note, type NoteKind, getNotes, noteHref } from "./notes";

/**
 * Answered questions: content/questions/<slug>.mdx, written by
 * `npm run authoring -- draft` and published once a person has read them.
 *
 * The page shows where every claim comes from, so this loader is strict in
 * the same way the authoring tool is: a `[S3]` in the answer that no citation
 * resolves is a build error, not a footnote that goes nowhere. Labels become
 * numbers in order of first use, and a citation the reviewer edited out of
 * the prose is dropped from the list with it.
 *
 * Drafts (`reviewed: false`) show up in `next dev`, marked, so they can be
 * read in place. They never reach a production build: the content gate
 * refuses to build while one exists.
 */

const DEFAULT_DIR = path.join(process.cwd(), "content", "questions");

const CitationSchema = z.object({
  key: z.string().regex(/^S\d+$/),
  source: z.string().min(1),
  title: z.string().min(1),
  author: z.string().nullish(),
  ref: z.string().nullish(),
  chapter: z.string().nullish(),
  section: z.string().nullish(),
  licence: z.string().nullish(),
  text: z.string().nullish(),
});

const FrontmatterSchema = z.object({
  title: z.string().min(1),
  question: z.string().nullish(),
  topics: z.array(z.string()).default([]),
  citations: z.array(CitationSchema).nullish(),
  reviewed: z.boolean().default(false),
  draftedAt: z
    .preprocess((v) => (v instanceof Date ? v.toISOString() : v), z.string())
    .nullish(),
});

export interface CitedNote {
  slug: string;
  title: string;
  kind: NoteKind;
  /** Where to read the passage: the note, or the manual's chapter, at its heading. */
  href: string;
}

export interface QuestionCitation {
  key: string;
  /** 1-based, in order of first use in the answer. */
  number: number;
  /** "World English Bible — Psalm 73:1-3", for screen readers and old drafts. */
  label: string;
  sourceSlug: string | null;
  sourceTitle: string | null;
  author: string | null;
  ref: string | null;
  /** Scripture only: the verses the claim rests on. */
  text: string | null;
  /** The public edition, from sources/manifest.json. */
  url: string | null;
  /** Set when the passage came from one of our sermon notes. */
  note: CitedNote | null;
}

export interface Question {
  slug: string;
  title: string;
  question: string;
  topics: string[];
  /** Paragraphs of prose, with `[S1]` labels left in for the page to render. */
  answer: string[];
  citations: QuestionCitation[];
  furtherReading: string[];
  reviewed: boolean;
  draftedAt: string | null;
  /** The opening of the answer, labels removed, for cards and meta tags. */
  excerpt: string;
}

export class QuestionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "QuestionError";
  }
}

const LABEL = /\[(S\d+)\]/g;

/** The body's three parts: the answer, the Sources block, the further reading. */
export function splitBody(body: string): { answer: string; sources: string; further: string } {
  const sourcesAt = body.search(/^## Sources\s*$/m);
  const furtherAt = body.search(/^## Further reading\s*$/m);
  const end = (from: number) =>
    [sourcesAt, furtherAt].filter((at) => at > from).reduce((a, b) => Math.min(a, b), body.length);
  const firstSection = [sourcesAt, furtherAt].filter((at) => at >= 0);
  const answerEnd = firstSection.length ? Math.min(...firstSection) : body.length;
  return {
    answer: body.slice(0, answerEnd),
    sources: sourcesAt >= 0 ? body.slice(sourcesAt, end(sourcesAt)).replace(/^## Sources\s*/, "") : "",
    further: furtherAt >= 0 ? body.slice(furtherAt, end(furtherAt)).replace(/^## Further reading\s*/, "") : "",
  };
}

/**
 * Prose paragraphs. Blockquotes are the authoring tool's banners ("Unreviewed
 * draft", "Citation problem"), which a reviewer should delete but which must
 * never be shown as part of an answer if one is left behind.
 */
export function answerParagraphs(answer: string): string[] {
  return answer
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p && !p.startsWith(">"))
    .map((p) => p.replace(/\s*\n\s*/g, " "));
}

function bulletLines(block: string): string[] {
  return block
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^[-*]\s+/.test(line))
    .map((line) => line.replace(/^[-*]\s+/, "").trim());
}

/** Drafts written before citations went into frontmatter: `- [S1] Title — Author — Ref`. */
function legacyCitations(sources: string): Map<string, string> {
  const labels = new Map<string, string>();
  for (const line of bulletLines(sources)) {
    const match = /^\[(S\d+)\]\s+(.*)$/.exec(line);
    if (match && match[2] !== "unresolved") labels.set(match[1], match[2].trim());
  }
  return labels;
}

function sourceUrls(): Map<string, string> {
  try {
    const manifest = loadManifest();
    return new Map(
      manifest.sources.flatMap((s) => (s.url ? [[s.slug, s.url] as [string, string]] : [])),
    );
  } catch {
    return new Map();
  }
}

export function excerptOf(paragraphs: string[], maxWords = 32): string {
  const words = (paragraphs[0] ?? "").replace(LABEL, "").replace(/\s+([.,;:!?])/g, "$1").split(/\s+/).filter(Boolean);
  return words.length > maxWords ? `${words.slice(0, maxWords).join(" ")}…` : words.join(" ");
}

export interface LoadOptions {
  dir?: string;
  /** Where to resolve sermon-note citations. Defaults to content/notes. */
  notes?: Note[];
  urls?: Map<string, string>;
  includeDrafts?: boolean;
}

export function parseQuestion(
  file: string,
  raw: string,
  options: { notes: Note[]; urls: Map<string, string> },
): Question {
  const slug = file.replace(/\.mdx?$/, "");
  const { data, content } = matter(raw);
  const parsed = FrontmatterSchema.safeParse(data);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join(".") || "frontmatter"}: ${i.message}`);
    throw new QuestionError(`content/questions/${file}: ${problems.join("; ")}`);
  }
  const meta = parsed.data;
  const parts = splitBody(content);
  const answer = answerParagraphs(parts.answer);

  const used: string[] = [];
  for (const paragraph of answer) {
    for (const match of paragraph.matchAll(LABEL)) if (!used.includes(match[1])) used.push(match[1]);
  }

  const structured = new Map((meta.citations ?? []).map((c) => [c.key, c]));
  const legacy = meta.citations ? new Map<string, string>() : legacyCitations(parts.sources);
  const unresolved = used.filter((key) => !structured.has(key) && !legacy.has(key));
  if (unresolved.length) {
    throw new QuestionError(
      `content/questions/${file}: the answer cites ${unresolved.join(", ")}, which no source in the file resolves. ` +
        "Every label on the page has to say where it came from: fix the label or restore its citation.",
    );
  }

  const citations = used.map((key, index): QuestionCitation => {
    const c = structured.get(key);
    if (!c) {
      return {
        key,
        number: index + 1,
        label: legacy.get(key) ?? key,
        sourceSlug: null,
        sourceTitle: null,
        author: null,
        ref: null,
        text: null,
        url: null,
        note: null,
      };
    }
    let note: CitedNote | null = null;
    if (c.source === NOTES_SOURCE_SLUG) {
      const found = options.notes.find((n) => n.title === c.chapter);
      if (!found) {
        throw new QuestionError(
          `content/questions/${file}: ${key} cites the sermon note "${c.chapter}", which is not in content/notes. ` +
            "If the note was renamed or removed, re-check this answer against the notes as they are now.",
        );
      }
      note = { slug: found.slug, title: found.title, kind: found.kind, href: noteHref(found, c.section ?? null) };
    }
    return {
      key,
      number: index + 1,
      label: [c.title, c.author, c.ref].filter(Boolean).join(" — "),
      sourceSlug: c.source,
      sourceTitle: c.title,
      author: c.author ?? null,
      ref: c.ref ?? null,
      text: c.text ?? null,
      url: note ? null : (options.urls.get(c.source) ?? null),
      note,
    };
  });

  return {
    slug,
    title: meta.title,
    question: meta.question ?? meta.title,
    topics: meta.topics,
    answer,
    citations,
    furtherReading: bulletLines(parts.further),
    reviewed: meta.reviewed,
    draftedAt: meta.draftedAt ?? null,
    excerpt: excerptOf(answer),
  };
}

const cache = new Map<string, Question[]>();

export function getQuestions(options: LoadOptions = {}): Question[] {
  const dir = options.dir ?? DEFAULT_DIR;
  const includeDrafts = options.includeDrafts ?? process.env.NODE_ENV !== "production";
  const cacheKey = `${dir}:${includeDrafts}`;
  const cached = !options.notes && cache.get(cacheKey);
  if (cached) return cached;

  const files = fs.existsSync(dir)
    ? fs.readdirSync(dir).filter((f) => /\.mdx?$/.test(f)).sort()
    : [];
  const context = { notes: options.notes ?? getNotes(), urls: options.urls ?? sourceUrls() };
  const questions = files
    .map((file) => parseQuestion(file, fs.readFileSync(path.join(dir, file), "utf8"), context))
    .filter((q) => includeDrafts || q.reviewed)
    .sort((a, b) => (b.draftedAt ?? "").localeCompare(a.draftedAt ?? "") || a.title.localeCompare(b.title));
  if (!options.notes) cache.set(cacheKey, questions);
  return questions;
}

export function getQuestion(slug: string, options: LoadOptions = {}): Question | undefined {
  return getQuestions(options).find((q) => q.slug === slug);
}

/** Answers that cite one chapter of a manual, for the chapter's page. */
export function questionsCitingChapter(noteSlug: string, chapterSlug: string, options: LoadOptions = {}): Question[] {
  const prefix = `/learn/${noteSlug}/${chapterSlug}`;
  return getQuestions(options).filter((q) =>
    q.citations.some((c) => c.note?.href === prefix || c.note?.href.startsWith(`${prefix}#`)),
  );
}

/** Answers that cite a given sermon note, for the note's own page. */
export function questionsCitingNote(noteSlug: string, options: LoadOptions = {}): Question[] {
  return getQuestions(options).filter((q) => q.citations.some((c) => c.note?.slug === noteSlug));
}
