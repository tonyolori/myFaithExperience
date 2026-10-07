/**
 * Text utilities shared by the chunker, the search path and the evals.
 *
 * Token counts here are estimates. The pipeline uses them to size chunks and
 * to warn when a chunk would overflow an embedder's context, neither of which
 * needs exactness; nothing bills by these numbers. Swapping in a real
 * tokenizer means replacing `estimateTokens` and re-running the chunker
 * tests, which assert shape (boundaries, overlap, verse integrity) rather
 * than exact counts.
 */

/** Average characters per token for English prose, measured across BPE vocabularies. */
const CHARS_PER_TOKEN = 4;

export function estimateTokens(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const words = trimmed.split(/\s+/).length;
  // Whichever estimate is larger: long words are under-counted by the
  // character rule, punctuation-heavy text by the word rule.
  return Math.max(Math.ceil(trimmed.length / CHARS_PER_TOKEN), Math.ceil(words * 1.3));
}

export function words(text: string): string[] {
  return text.trim().split(/\s+/).filter(Boolean);
}

export function countWords(text: string): number {
  return text.trim() ? words(text).length : 0;
}

/** Collapses whitespace and normalises the dashes and quotes ebooks are full of. */
export function normaliseWhitespace(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/ /g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Words dropped before a full-text search. Short function words carry no
 * lexical signal, and websearch_to_tsquery would drop most of them anyway;
 * removing them here keeps what leaves this process small and predictable.
 */
const STOPWORDS = new Set(
  ("a about above after again against all am an and any are aren as at be because been before being below " +
    "between both but by can cannot could couldn did didn do does doesn doing don down during each few for " +
    "from further had hadn has hasn have haven having he her here hers herself him himself his how i if in " +
    "into is isn it its itself just ll me more most my myself no nor not now of off on once only or other " +
    "ought our ours ourselves out over own re same shan she should shouldn so some such than that the their " +
    "theirs them themselves then there these they this those through to too under until up ve very was wasn " +
    "we were weren what when where which while who whom why will with won would wouldn you your yours " +
    "yourself yourselves im ive dont cant ill really get got go going just like feel feels feeling " +
    "since also still even yet though although much many must might shall").split(" "),
);

export function isStopword(word: string): boolean {
  return STOPWORDS.has(word);
}

/**
 * The search terms taken from a piece of free text, for the full-text half of
 * the corpus search. Lower-cased, punctuation stripped, stopwords and numbers
 * dropped, de-duplicated in first-seen order, and capped. (The prayer route
 * no longer searches at all: see lib/retrieval/themes.ts.)
 */
export function searchTerms(text: string, max = 12): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.toLowerCase().split(/[^\p{L}\p{N}'-]+/u)) {
    // Apostrophes come out entirely: it makes "can't" match the stopword
    // list, and it means only plain letters and digits leave this process.
    const word = raw.replace(/'/g, "").replace(/^-+|-+$/g, "");
    if (word.length < 3 || STOPWORDS.has(word)) continue;
    // Numbers carry no meaning for a text search and can carry a great deal
    // about a person: ages, dates, phone numbers. They stay here.
    if (!/\p{L}/u.test(word)) continue;
    if (seen.has(word)) continue;
    seen.add(word);
    out.push(word);
    if (out.length >= max) break;
  }
  return out;
}

/** Splits prose into paragraphs, keeping markdown headings as their own block. */
export function paragraphs(text: string): string[] {
  return normaliseWhitespace(text)
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/**
 * Sentence split for the last-resort case: one paragraph longer than a whole
 * chunk. Abbreviations that end in a period are left attached, including the
 * scripture-heavy ones ("St.", "cf.", "v.", "vv.", "ch.").
 */
const ABBREVIATIONS = /\b(?:mr|mrs|ms|dr|st|rev|fr|prof|vs|cf|ch|chap|v|vv|e\.g|i\.e|etc|no|vol)\.$/i;

export function sentences(text: string): string[] {
  const parts = text.split(/(?<=[.!?][)"'’”]?)\s+/);
  const out: string[] = [];
  for (const part of parts) {
    const previous = out[out.length - 1];
    if (previous && ABBREVIATIONS.test(previous)) out[out.length - 1] = `${previous} ${part}`;
    else out.push(part);
  }
  return out.filter((s) => s.trim());
}

/** sha256 of a string, as lowercase hex. Used as the chunk text fingerprint. */
export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * A full-text query for `websearch_to_tsquery`.
 *
 * Joined with `or`, not spaces: spaces mean AND, and a prayer's worth of
 * words ANDed together matches nothing. Ranking sorts out which of the
 * matches are worth having.
 */
export function ftsQuery(text: string, max = 12): string {
  return searchTerms(text, max).join(" or ");
}
