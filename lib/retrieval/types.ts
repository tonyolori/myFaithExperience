/**
 * The retrieval corpus, as TypeScript sees it.
 *
 * The prime directive for everything in lib/retrieval and the CLIs above it:
 * an answer may only assert what a retrieved chunk says. Every citation is
 * built from the metadata on a chunk that was actually passed into the
 * prompt, never from the model's reply. If the chunks do not answer the
 * question, the answer is "the sources here don't cover this".
 */

/** Mirrors the `public.licence_tier` enum in the migration. */
export const LICENCE_TIERS = ["public-domain", "licensed", "own", "reference-only"] as const;
export type Licence = (typeof LICENCE_TIERS)[number];

/**
 * Tiers whose text may appear, quoted, in generated output.
 * `reference-only` is not here and never can be: in-copyright books exist as
 * pointer citations ("Keller works through this in chapter 3") and nothing
 * more. The database refuses to store a reference-only chunk at all.
 */
export const QUOTABLE_LICENCES = ["public-domain", "licensed", "own"] as const;
export type QuotableLicence = (typeof QUOTABLE_LICENCES)[number];

export function isLicence(value: unknown): value is Licence {
  return typeof value === "string" && (LICENCE_TIERS as readonly string[]).includes(value);
}

export function isQuotable(licence: Licence): licence is QuotableLicence {
  return (QUOTABLE_LICENCES as readonly string[]).includes(licence);
}

/** A row of `public.sources`. */
export interface Source {
  id: string;
  slug: string;
  title: string;
  author: string | null;
  licence: Licence;
  year: number | null;
  url: string | null;
  notes: string | null;
  isScripture: boolean;
  /** Quoting limit recorded for a `licensed` source; null means none recorded. */
  quoteMaxWords: number | null;
  embedModel: string | null;
  embedDim: number | null;
  ingestedAt: string | null;
}

/** Scripture position, kept as fields so an explicit reference is a lookup. */
export interface VerseRange {
  book: string;
  chapter: number;
  verseStart: number;
  verseEnd: number;
}

/** A row of `public.chunks`, with its source's metadata joined on. */
export interface Chunk {
  id: string;
  sourceId: string;
  sourceSlug: string;
  sourceTitle: string;
  sourceAuthor: string | null;
  chapter: string | null;
  section: string | null;
  /** Display citation built at ingest time: "Philippians 4:6-7", "Letter 4". */
  ref: string | null;
  book: string | null;
  chapterNum: number | null;
  verseStart: number | null;
  verseEnd: number | null;
  text: string;
  licence: Licence;
  tokenCount: number;
}

/** How a chunk reached the result set. Recorded so evals can tell them apart. */
export type MatchedBy = "vector" | "text" | "both" | "reference";

export interface RetrievedChunk extends Chunk {
  /** Fused score. Comparable within one result set only. */
  score: number;
  matchedBy: MatchedBy;
  /** 1-based rank in each list that found it, for debugging and evals. */
  ranks: { vector?: number; text?: number };
  /** Set when a note's keywords kept this passage a place: the words that matched. */
  keywords?: string[];
}

/** What the live prayer route passes into its prompt. Scripture only. */
export interface ScripturePassage {
  id: string;
  sourceSlug: string;
  sourceTitle: string;
  ref: string;
  book: string;
  chapter: number;
  verseStart: number;
  verseEnd: number;
  text: string;
  matchedBy: "reference" | "search";
}
