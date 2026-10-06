import { readEntry, readZip } from "./epub";
import { bookFromCode } from "./references";
import type { Licence } from "./types";

/**
 * Turning the canonical downloads into text the chunker can read well.
 *
 * The corpus is not in git, so it has to be reassembled on every machine that
 * ingests it. Doing that by hand invites two mistakes, both of which happened
 * while this file was written: fetching the wrong edition, and fetching a
 * copyrighted edition of a public-domain work. So each adapter does two
 * things.
 *
 * 1. It checks the rights statement inside the file against the licence the
 *    manifest claims, and refuses on a mismatch. Project Gutenberg's #5657
 *    "Practice of the Presence of God" is a copyrighted 2002 edition; the
 *    public-domain 1895 translation is #13871. Nothing about the title says so.
 * 2. It turns the publisher's layout into the headings the chunker reads, so
 *    a citation says "First Conversation" or "Morning, January 1" instead of
 *    just the book's title.
 */

export type CorpusAdapter = "gutenberg" | "ccel" | "ebible-vpl";
export const CORPUS_ADAPTERS = ["gutenberg", "ccel", "ebible-vpl"] as const;

export class RightsCheckError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RightsCheckError";
  }
}

const SMALL_WORDS = new Set(["a", "an", "and", "at", "by", "for", "in", "of", "on", "or", "the", "to", "with"]);
const ROMAN = /^[IVXLCDM]+$/;

/** "FIRST CONVERSATION." → "First Conversation"; "BOOK XIII" → "Book XIII". */
export function titleCase(heading: string): string {
  return heading
    .replace(/[.\s]+$/, "")
    .split(/\s+/)
    .map((word, index) => {
      const bare = word.replace(/[^A-Za-z]/g, "");
      if (ROMAN.test(bare) && bare.length <= 5 && index > 0) return word;
      const lower = word.toLowerCase();
      if (index > 0 && SMALL_WORDS.has(lower)) return lower;
      return lower.replace(/[a-z]/, (c) => c.toUpperCase());
    })
    .join(" ");
}

function blocks(lines: string[]): string[][] {
  const out: string[][] = [];
  let current: string[] = [];
  for (const line of lines) {
    if (line.trim()) current.push(line);
    else if (current.length) {
      out.push(current);
      current = [];
    }
  }
  if (current.length) out.push(current);
  return out;
}

function isUpperLine(line: string): boolean {
  return /[A-Z]/.test(line) && !/[a-z]/.test(line) && line.trim().length < 80;
}

/** _emphasis_ as Gutenberg writes it, which would otherwise end up in quotations. */
function stripEmphasis(text: string): string {
  return text.replace(/(^|[\s("'])_([^_]+)_(?=[\s).,;:!?"']|$)/g, "$1$2");
}

// ---------------------------------------------------------------------------
// Project Gutenberg
// ---------------------------------------------------------------------------

export function checkGutenbergRights(raw: string, licence: Licence): void {
  if (licence !== "public-domain") return;
  const header = raw.slice(0, 4000);
  if (/COPYRIGHTED Project Gutenberg eBook/i.test(header)) {
    throw new RightsCheckError(
      "Project Gutenberg marks this eBook as COPYRIGHTED, but the manifest says public-domain. This is a modern edition of an old work; find the public-domain edition instead.",
    );
  }
}

/**
 * The text between Gutenberg's START and END markers, with its all-caps
 * headings turned into markdown. BOOK and PART open a chapter, CHAPTER opens
 * a section, and any other standalone capitalised heading ("FIRST
 * CONVERSATION.", "LETTERS.") opens a chapter. Capitalised blocks of more
 * than three lines are title pages and tables of contents, and are dropped.
 */
export function cleanGutenberg(raw: string): string {
  const lines = raw.replace(/\r\n?/g, "\n").split("\n");
  const start = lines.findIndex((line) => /^\*\*\* ?START OF/i.test(line));
  const end = lines.findIndex((line) => /^\*\*\* ?END OF/i.test(line));
  if (start < 0 || end < 0 || end <= start) {
    throw new RightsCheckError("No Project Gutenberg START/END markers: this does not look like a Gutenberg text.");
  }
  const out: string[] = [];
  for (const block of blocks(lines.slice(start + 1, end))) {
    const joined = block.map((line) => line.trim()).join(" ");
    // Tables of contents: the word itself, and any block that lists three or
    // more chapters. Retrieved, a contents page matches every question and
    // answers none of them.
    if (/^(?:table of )?contents\.?$/i.test(joined)) continue;
    if ((joined.match(/\bCHAPTER\s+[IVXLC\d]+\b/gi) ?? []).length >= 3) continue;
    if (block.every(isUpperLine)) {
      if (block.length > 3) continue;
      const heading = titleCase(block.map((line) => line.trim().replace(/\.$/, "")).join(": "));
      const upper = block[0].trim().toUpperCase();
      const level = /^(?:THE\s+\w+\s+BOOK|BOOK\s+[IVXLC\d]+|PART\s+[IVXLC\d]+)\b/.test(upper)
        ? "#"
        : /^CHAPTER\s+[IVXLC\d]+\b/.test(upper)
          ? "###"
          : "##";
      out.push(`${level} ${heading}`);
      continue;
    }
    out.push(stripEmphasis(block.map((line) => line.trim()).join(" ")));
  }
  return out.join("\n\n");
}

// ---------------------------------------------------------------------------
// Christian Classics Ethereal Library (plain-text export)
// ---------------------------------------------------------------------------

export function checkCcelRights(raw: string, licence: Licence): void {
  if (licence !== "public-domain") return;
  const header = raw.slice(0, 2000);
  if (!/Rights:\s*Public Domain/i.test(header)) {
    throw new RightsCheckError(
      "CCEL does not mark this text 'Rights: Public Domain', but the manifest says public-domain. Check the edition before ingesting it.",
    );
  }
}

const MONTHS = /^(?:January|February|March|April|May|June|July|August|September|October|November|December)$/;

/**
 * CCEL's text export: a metadata header, body text indented three spaces,
 * headings at column zero, bracketed link numbers, navigation lines, and a
 * References list of URLs at the end. Headings become `##`; a catechism's
 * "Q12:" lines each become their own heading, so every question is its own
 * chunk and its own citation.
 */
export function cleanCcel(raw: string): string {
  let lines = raw.replace(/\r\n?/g, "\n").split("\n");
  const title = lines.findIndex((line) => /^\s*Title:/.test(line));
  if (title >= 0) {
    const close = lines.findIndex((line, i) => i > title && /^\s*_{10,}\s*$/.test(line));
    if (close > 0) lines = lines.slice(close + 1);
  }
  // The back matter: CCEL's scripture indexes and its list of link targets.
  // Lists of references pointing into the book are not the author's words.
  const backMatter = lines.findIndex((line) => /^(?:References|Indexes|Index of\b.*)\s*$/.test(line));
  if (backMatter >= 0) lines = lines.slice(0, backMatter);

  const cleaned = lines
    .map((line) => line.replace(/\[\d+\]/g, ""))
    .filter(
      (line) =>
        !/^\s*_{10,}\s*$/.test(line) &&
        !/^\s*Go To (?:Morning|Evening) Reading\s*$/i.test(line) &&
        !/^\s*(?:\d{1,2}(?:st|nd|rd|th),?\s*)+$/.test(line) &&
        !MONTHS.test(line.trim()) &&
        !/Christian Classics Ethereal|Library at Calvin College|generated on demand from ThML/.test(line),
    );

  const out: string[] = [];
  for (const block of blocks(cleaned)) {
    const [first] = block;
    if (block.length === 1 && /^\S/.test(first) && first.trim().length < 80) {
      out.push(`## ${first.trim()}`);
      continue;
    }
    const text = block.map((line) => line.trim()).join(" ");
    // CCEL's own editorial notes are bracketed; they are not the author's words.
    if (/^\[[\s\S]*\]$/.test(text)) continue;
    const question = /^Q(\d+)[:.]\s/.exec(text);
    if (question) out.push(`## Q${question[1]}`);
    out.push(text);
  }
  return out.join("\n\n");
}

// ---------------------------------------------------------------------------
// ebible.org verse-per-line zip
// ---------------------------------------------------------------------------

export interface VplResult {
  text: string;
  kept: number;
  /** Deuterocanonical and other books outside the 66-book table. */
  dropped: number;
  droppedBooks: string[];
}

/**
 * ebible.org's `*_vpl.zip`: one verse per line, prefixed with a book code.
 * Only the 66 books the reference table knows are kept; the rest (the WEB
 * ships the deuterocanon too) are counted and reported, not guessed at.
 */
export function extractVpl(zip: Buffer, licence: Licence): VplResult {
  const entries = readZip(zip);
  const names = [...entries.keys()];
  const vplName = names.find((name) => /_vpl\.txt$/i.test(name));
  if (!vplName) throw new RightsCheckError("The zip holds no *_vpl.txt file.");
  if (licence === "public-domain") {
    const aboutName = names.find((name) => /_about\.html?$/i.test(name));
    const about = aboutName ? readEntry(zip, entries.get(aboutName)!).toString("utf8") : "";
    if (!/is in the Public Domain/i.test(about.replace(/<[^>]+>/g, " "))) {
      throw new RightsCheckError(
        "The translation's about file does not say it is in the public domain, but the manifest says public-domain.",
      );
    }
  }
  const raw = readEntry(zip, entries.get(vplName)!).toString("utf8").replace(/\r\n?/g, "\n");
  const kept: string[] = [];
  const dropped = new Set<string>();
  let droppedLines = 0;
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    const code = line.split(/\s+/, 1)[0];
    if (bookFromCode(code)) kept.push(line.trim());
    else {
      droppedLines++;
      dropped.add(code);
    }
  }
  return { text: `${kept.join("\n")}\n`, kept: kept.length, dropped: droppedLines, droppedBooks: [...dropped].sort() };
}
