import { bookFromCode, formatRef, normaliseBook } from "./references";
import { estimateTokens, normaliseWhitespace, sentences } from "./text";

/**
 * Chunking.
 *
 * A chunk is the unit that gets retrieved, quoted and cited, so its edges
 * have to fall where a reader would put them. Splitting every 600 tokens
 * regardless of the text produces chunks that begin mid-argument and end
 * mid-sentence, and a citation to one of those is worse than no citation:
 * it looks precise and isn't.
 *
 * So: chapters are hard boundaries, sections and paragraphs are soft ones,
 * sentences are the last resort, and scripture is chunked by passage with a
 * verse never split. Chunks carry ~15% overlap so a claim that straddles a
 * boundary is still whole somewhere. Scripture gets no overlap — a verse
 * appearing in two chunks means the same citation twice.
 */

export const DEFAULT_TARGET_TOKENS = 600;
export const DEFAULT_OVERLAP_RATIO = 0.15;
/** Scripture retrieves better as passages than as pages. */
export const DEFAULT_SCRIPTURE_TARGET_TOKENS = 180;

export interface ChunkDraft {
  ordinal: number;
  chapter: string | null;
  section: string | null;
  book: string | null;
  chapterNum: number | null;
  verseStart: number | null;
  verseEnd: number | null;
  ref: string | null;
  text: string;
  tokenCount: number;
}

export interface ChunkOptions {
  targetTokens?: number;
  overlapRatio?: number;
}

/** A paragraph with the headings that were in force above it. */
export interface Block {
  chapter: string | null;
  section: string | null;
  text: string;
  tokens: number;
}

const SETEXT_H1 = /^=+$/;
const SETEXT_H2 = /^-{3,}$/;
/**
 * Plain-text books rarely use markdown; these are the headings they do use.
 * Only consulted when a file has no markdown headings at all, and never for a
 * scripture reference: in Spurgeon, "Psalm 100:2" under a reading is the
 * text it is about, not a new chapter.
 */
const PLAIN_CHAPTER = /^\s*(chapter|letter|book|part|psalm|conversation|meditation)\s+([\divxlcm]+)\b(?!\s*[:.]\s*\d)/i;

/**
 * Markdown and plain text into blocks. `#`/`##` (and their setext forms) open
 * a chapter; `###` and below open a section; everything else is a paragraph
 * under whatever is currently open.
 */
export function toBlocks(input: string): Block[] {
  const text = normaliseWhitespace(input);
  const lines = text.split("\n");
  // A file with real headings is trusted to have marked all of them.
  const guessHeadings = !/^#{1,6}\s/m.test(text);
  const blocks: Block[] = [];
  let chapter: string | null = null;
  let section: string | null = null;
  let buffer: string[] = [];

  const flush = () => {
    const body = buffer.join("\n").trim();
    buffer = [];
    if (!body) return;
    blocks.push({ chapter, section, text: body, tokens: estimateTokens(body) });
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const next = lines[i + 1] ?? "";
    const atx = /^(#{1,6})\s+(.*)$/.exec(line);
    const setext = line.trim() && (SETEXT_H1.test(next) ? 1 : SETEXT_H2.test(next) ? 2 : 0);

    if (atx) {
      flush();
      const level = atx[1].length;
      const title = atx[2].trim();
      if (level <= 2) { chapter = title; section = null; } else { section = title; }
      continue;
    }
    if (setext) {
      flush();
      const title = line.trim();
      if (setext === 1) { chapter = title; section = null; } else { section = title; }
      i++;
      continue;
    }
    if (!line.trim()) { flush(); continue; }
    if (guessHeadings && PLAIN_CHAPTER.test(line) && line.trim().length < 80) {
      flush();
      chapter = line.trim();
      section = null;
      continue;
    }
    buffer.push(line);
  }
  flush();
  return blocks;
}

/**
 * Prose into chunks. A chapter change always starts a new chunk; within a
 * chapter, paragraphs accumulate up to the target and the tail of the
 * previous chunk is carried over as overlap.
 */
export function chunkProse(input: string, options: ChunkOptions = {}): ChunkDraft[] {
  const target = options.targetTokens ?? DEFAULT_TARGET_TOKENS;
  const overlapTokens = Math.round(target * (options.overlapRatio ?? DEFAULT_OVERLAP_RATIO));
  const blocks = splitOversizedBlocks(toBlocks(input), target);
  const chunks: ChunkDraft[] = [];
  let current: Block[] = [];
  let tokens = 0;

  const emit = () => {
    if (!current.length) return;
    const text = current.map((b) => b.text).join("\n\n");
    // The citation is the heading path the chunk opens under: "First
    // Conversation", "Book I, Chapter III", "Morning, January 1".
    const ref = [current[0].chapter, current[0].section].filter(Boolean).join(", ") || null;
    chunks.push({
      ordinal: chunks.length,
      chapter: current[0].chapter,
      section: current[0].section,
      book: null,
      chapterNum: null,
      verseStart: null,
      verseEnd: null,
      ref,
      text,
      tokenCount: estimateTokens(text),
    });
  };

  for (const block of blocks) {
    const chapterChanged = current.length > 0 && current[0].chapter !== block.chapter;
    if (chapterChanged || (current.length > 0 && tokens + block.tokens > target)) {
      emit();
      // Overlap, but only inside a chapter: carrying the end of one chapter
      // into the start of the next would attribute it to the wrong place.
      current = chapterChanged ? [] : tail(current, overlapTokens);
      tokens = current.reduce((sum, b) => sum + b.tokens, 0);
    }
    current.push(block);
    tokens += block.tokens;
  }
  emit();
  return chunks;
}

/**
 * The overlap carried into the next chunk: whole paragraphs from the end of
 * this one, up to `budget` tokens. When even the last paragraph is bigger
 * than the budget — a long unbroken argument — its closing sentences are
 * carried instead, so overlap never inflates the next chunk past its target.
 */
function tail(blocks: Block[], budget: number): Block[] {
  if (budget <= 0 || !blocks.length) return [];
  const out: Block[] = [];
  let tokens = 0;
  for (let i = blocks.length - 1; i >= 0; i--) {
    if (tokens + blocks[i].tokens > budget) break;
    out.unshift(blocks[i]);
    tokens += blocks[i].tokens;
  }
  if (out.length) return out;

  // Closing sentences instead, never more than the budget. A final sentence
  // longer than the whole budget means no overlap for this boundary, which
  // is better than a chunk that silently runs past its target.
  const last = blocks[blocks.length - 1];
  const carried: string[] = [];
  let carriedTokens = 0;
  for (const sentence of [...sentences(last.text)].reverse()) {
    const size = estimateTokens(sentence);
    if (carriedTokens + size > budget) break;
    carried.unshift(sentence);
    carriedTokens += size;
  }
  const text = carried.join(" ").trim();
  return text ? [{ ...last, text, tokens: estimateTokens(text) }] : [];
}

/** A paragraph longer than a whole chunk is split at sentence ends, never mid-sentence. */
function splitOversizedBlocks(blocks: Block[], target: number): Block[] {
  const out: Block[] = [];
  for (const block of blocks) {
    if (block.tokens <= target) { out.push(block); continue; }
    let buffer: string[] = [];
    let tokens = 0;
    const flush = () => {
      const text = buffer.join(" ").trim();
      buffer = [];
      tokens = 0;
      if (text) out.push({ ...block, text, tokens: estimateTokens(text) });
    };
    for (const sentence of sentences(block.text).flatMap((s) => splitRunOn(s, target))) {
      const size = estimateTokens(sentence);
      if (tokens && tokens + size > target) flush();
      buffer.push(sentence);
      tokens += size;
    }
    flush();
  }
  return out;
}

/**
 * The genuinely last resort: one "sentence" longer than a whole chunk — a
 * list with no full stops, or a translator's four-hundred-word period. It is
 * cut into runs of whole words, because a chunk longer than the embedder's
 * window would otherwise be truncated without anyone being told.
 */
function splitRunOn(sentence: string, target: number): string[] {
  if (estimateTokens(sentence) <= target) return [sentence];
  const parts = sentence.split(/\s+/);
  const out: string[] = [];
  let run: string[] = [];
  for (const word of parts) {
    run.push(word);
    if (estimateTokens(run.join(" ")) >= target) {
      out.push(run.join(" "));
      run = [];
    }
  }
  if (run.length) out.push(run.join(" "));
  return out;
}

// ---------------------------------------------------------------------------
// Scripture
// ---------------------------------------------------------------------------

export interface Verse {
  book: string;
  chapter: number;
  verse: number;
  text: string;
}

const VERSE_LINE = /^\s*(?:([1-3]?\s*[A-Za-z][A-Za-z\s]*?)\s+)?(\d{1,3})[:.](\d{1,3})\s+(.*\S)\s*$/;
const BOOK_HEADING = /^\s*(?:the\s+)?(?:book\s+of\s+|(?:first|second|third)\s+(?:book\s+of\s+)?)?([1-3]?\s*[A-Za-z][A-Za-z\s]*?)\s*$/i;

/**
 * Verse-per-line plain text, which is how every public-domain Bible worth
 * using is distributed:
 *
 *     Philippians 4:6 In nothing be anxious, but in everything...
 *     4:7 And the peace of God...            (book carried from above)
 *     Philippians                            (a bare book heading)
 *
 * Lines that are not verses are ignored rather than guessed at, and the
 * count of skipped lines is returned so ingest can report it.
 */
export function parseVerses(input: string, fallbackBook?: string): { verses: Verse[]; skipped: number } {
  const verses: Verse[] = [];
  let book = fallbackBook ? normaliseBook(fallbackBook) : null;
  let skipped = 0;
  for (const line of normaliseWhitespace(input).split("\n")) {
    if (!line.trim()) continue;
    const match = VERSE_LINE.exec(line);
    if (match) {
      if (match[1]) {
        // A line that names its book is filed under that book or not at all.
        // Carrying the previous book forward here would put Tobit's verses
        // under Malachi. Following lines that name no book are skipped too,
        // until a book we know appears.
        book = normaliseBook(match[1]) ?? bookFromCode(match[1]);
      }
      if (!book) { skipped++; continue; }
      verses.push({
        book,
        chapter: Number(match[2]),
        verse: Number(match[3]),
        text: match[4].trim(),
      });
      continue;
    }
    const heading = BOOK_HEADING.exec(line);
    const named = heading ? normaliseBook(heading[1]) ?? bookFromCode(heading[1]) : null;
    if (named) { book = named; continue; }
    skipped++;
  }
  return { verses, skipped };
}

/**
 * Verses into passages. A chunk never spans a chapter and never contains
 * part of a verse; verse numbers are kept as columns so an explicit
 * reference resolves by lookup.
 */
export function chunkScripture(verses: Verse[], options: ChunkOptions = {}): ChunkDraft[] {
  const target = options.targetTokens ?? DEFAULT_SCRIPTURE_TARGET_TOKENS;
  const chunks: ChunkDraft[] = [];
  let current: Verse[] = [];
  let tokens = 0;

  const emit = () => {
    if (!current.length) return;
    const first = current[0];
    const last = current[current.length - 1];
    const text = current.map((v) => `${v.verse} ${v.text}`).join(" ");
    const ref = formatRef({
      book: first.book,
      chapter: first.chapter,
      verseStart: first.verse,
      verseEnd: last.verse,
    });
    chunks.push({
      ordinal: chunks.length,
      chapter: `${first.book} ${first.chapter}`,
      section: null,
      book: first.book,
      chapterNum: first.chapter,
      verseStart: first.verse,
      verseEnd: last.verse,
      ref,
      text,
      tokenCount: estimateTokens(text),
    });
    current = [];
    tokens = 0;
  };

  for (const verse of verses) {
    const previous = current[current.length - 1];
    const newChapter = previous && (previous.book !== verse.book || previous.chapter !== verse.chapter);
    const size = estimateTokens(verse.text);
    if (previous && (newChapter || tokens + size > target)) emit();
    current.push(verse);
    tokens += size;
  }
  emit();
  return chunks;
}
