import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import { z } from "zod";
import { KEYWORD, KEYWORD_MESSAGE } from "@/lib/retrieval/keywords";
import { type Chapter, chaptersOf, locateSection } from "./chapters";
import { getCollections } from "./collections";
import { headingId } from "./markdown";

/**
 * Sermon notes and key truths: content/notes/<slug>.md.
 *
 * The same files feed two things. Ingest reads them into the retrieval corpus
 * (source `myfaithexperience-notes` in sources/manifest.json), so drafted
 * answers can rest on them and cite them. The site publishes each one at
 * /notes/<slug> with a download, so a reader can go from a citation to the
 * whole note.
 *
 * A citation finds its note by title: ingest makes the frontmatter title the
 * chunk's chapter. Titles therefore have to be unique, and renaming a note
 * means re-ingesting it and re-checking the answers that cite it.
 */

export const NOTES_SOURCE_SLUG = "myfaithexperience-notes";

/** Sermon notes are short; a manual is a long teaching document like Finding Salaam's. */
export const NOTE_KINDS = ["sermon", "manual"] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];

export function noteKindLabel(kind: NoteKind): string {
  return kind === "manual" ? "Training manual" : "Sermon notes";
}

const DEFAULT_DIR = path.join(process.cwd(), "content", "notes");

/** An original file to offer for download, beside the note in files/. */
const DOWNLOAD_TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".doc": "application/msword",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
};

const isoDate = z.preprocess(
  // YAML reads `date: 2026-09-28` as a Date; a quoted one stays a string.
  (value) => (value instanceof Date ? value.toISOString().slice(0, 10) : value),
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD"),
);

const FrontmatterSchema = z.object({
  title: z.string().trim().min(1, "a note needs a title"),
  kind: z.enum(NOTE_KINDS).default("sermon"),
  /**
   * Words that send a question to this note: a question that mentions any of
   * them draws on it, both when an answer is drafted and in the ask box.
   */
  keywords: z.array(z.string().trim().regex(KEYWORD, KEYWORD_MESSAGE)).default([]),
  /** The slug of a file in content/collections/: where this comes from, for /learn. */
  collection: z.string().trim().min(1).nullish(),
  /** The ministry within the collection that wrote it, such as "Finding Salaam". */
  ministry: z.string().trim().min(1).nullish(),
  preacher: z.string().trim().min(1).nullish(),
  date: isoDate.nullish(),
  scripture: z.array(z.string().trim().min(1)).default([]),
  summary: z.string().trim().min(1).nullish(),
  /** File name inside content/notes/files/ to offer instead of the text. */
  file: z.string().trim().min(1).nullish(),
});

export interface NoteDownload {
  /** Absolute path of the original, or null when the text itself is offered. */
  path: string | null;
  filename: string;
  contentType: string;
}

export interface Note {
  slug: string;
  title: string;
  kind: NoteKind;
  keywords: string[];
  collection: string | null;
  ministry: string | null;
  preacher: string | null;
  date: string | null;
  scripture: string[];
  summary: string | null;
  /** The note's Markdown, without frontmatter. */
  body: string;
  download: NoteDownload;
}

export class NoteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NoteError";
  }
}

function readNote(dir: string, file: string): Note {
  const slug = file.replace(/\.mdx?$/, "");
  const { data, content } = matter(fs.readFileSync(path.join(dir, file), "utf8"));
  const parsed = FrontmatterSchema.safeParse(data);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join(".") || "frontmatter"}: ${i.message}`);
    throw new NoteError(`content/notes/${file}: ${problems.join("; ")}`);
  }
  const meta = parsed.data;

  let download: NoteDownload = {
    path: null,
    filename: `${slug}.txt`,
    contentType: "text/plain; charset=utf-8",
  };
  if (meta.file) {
    const original = path.resolve(dir, "files", meta.file);
    if (!original.startsWith(path.resolve(dir, "files") + path.sep)) {
      throw new NoteError(`content/notes/${file}: file must name something inside content/notes/files/`);
    }
    const ext = path.extname(original).toLowerCase();
    if (!DOWNLOAD_TYPES[ext]) {
      throw new NoteError(
        `content/notes/${file}: ${meta.file} is not a type the site offers (${Object.keys(DOWNLOAD_TYPES).join(", ")})`,
      );
    }
    if (!fs.existsSync(original)) {
      throw new NoteError(`content/notes/${file}: names ${meta.file}, but content/notes/files/${meta.file} does not exist`);
    }
    download = { path: original, filename: `${slug}${ext}`, contentType: DOWNLOAD_TYPES[ext] };
  }

  return {
    slug,
    title: meta.title,
    kind: meta.kind,
    keywords: meta.keywords,
    collection: meta.collection ?? null,
    ministry: meta.ministry ?? null,
    preacher: meta.preacher ?? null,
    date: meta.date ?? null,
    scripture: meta.scripture,
    summary: meta.summary ?? null,
    body: content.trim(),
    download,
  };
}

const cache = new Map<string, Note[]>();

/** Every note, newest first. Files starting with `_` are templates and skipped. */
export function getNotes(dir = DEFAULT_DIR): Note[] {
  const cached = cache.get(dir);
  if (cached) return cached;
  const files = fs.existsSync(dir)
    ? fs
        .readdirSync(dir)
        .filter((f) => /\.mdx?$/.test(f) && !f.startsWith("_"))
        .sort()
    : [];
  const notes = files.map((file) => readNote(dir, file));

  // Collections live beside the notes, in content/collections.
  const collections = new Set(getCollections(path.join(dir, "..", "collections")).map((c) => c.slug));
  for (const note of notes) {
    if (note.collection && !collections.has(note.collection)) {
      throw new NoteError(
        `content/notes/${note.slug}.md is in collection "${note.collection}", but there is no content/collections/${note.collection}.md`,
      );
    }
  }

  const byTitle = new Map<string, string>();
  for (const note of notes) {
    const other = byTitle.get(note.title);
    if (other) {
      throw new NoteError(
        `content/notes/${other}.md and ${note.slug}.md share the title "${note.title}". Citations find a note by its title, so each must be unique.`,
      );
    }
    byTitle.set(note.title, note.slug);
  }

  notes.sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "") || a.title.localeCompare(b.title));
  cache.set(dir, notes);
  return notes;
}

export function getNote(slug: string, dir = DEFAULT_DIR): Note | undefined {
  return getNotes(dir).find((note) => note.slug === slug);
}

/** The note a corpus chunk came from: ingest stores the note's title as the chunk's chapter. */
export function noteByTitle(title: string, dir = DEFAULT_DIR): Note | undefined {
  return getNotes(dir).find((note) => note.title === title);
}

const chapterCache = new Map<string, Chapter[]>();

/** A manual's chapters (see chapters.ts). A sermon note is one page and has none. */
export function noteChapters(note: Pick<Note, "kind" | "body">): Chapter[] {
  if (note.kind !== "manual") return [];
  let chapters = chapterCache.get(note.body);
  if (!chapters) {
    chapters = chaptersOf(note.body);
    chapterCache.set(note.body, chapters);
  }
  return chapters;
}

/**
 * Where a note is read, and where in it a heading is. A manual is read a
 * chapter at a time on /learn; a sermon note is one page on /notes.
 */
export function noteHref(note: Pick<Note, "slug" | "title" | "kind" | "body">, heading: string | null = null): string {
  if (note.kind === "manual") {
    const found = locateSection(noteChapters(note), heading);
    if (!found) return `/learn/${note.slug}`;
    return `/learn/${note.slug}/${found.chapter.slug}${found.anchor ? `#${found.anchor}` : ""}`;
  }
  const anchor = heading && heading !== note.title ? `#${headingId(heading)}` : "";
  return `/notes/${note.slug}${anchor}`;
}

/** "Pastor Ade · 28 September 2026" */
export function noteByline(note: Pick<Note, "preacher" | "date">): string {
  const date = note.date
    ? new Date(`${note.date}T12:00:00Z`).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      })
    : null;
  return [note.preacher, date].filter(Boolean).join(" · ");
}

/**
 * The text download, offered when no original file is attached: plain text
 * opens on any phone, which a .md file does not.
 */
export function noteAsText(note: Note, siteUrl: string): string {
  const header = [
    note.title,
    noteByline(note),
    note.scripture.length ? `Scripture: ${note.scripture.join("; ")}` : "",
  ].filter(Boolean);
  return [
    header.join("\n"),
    note.summary ?? "",
    note.body,
    `From Faith Experience: ${siteUrl}/notes/${note.slug}`,
  ]
    .filter(Boolean)
    .join("\n\n")
    .concat("\n");
}

/** Test seam. */
export function clearNotesCache(): void {
  cache.clear();
}
