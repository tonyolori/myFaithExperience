import { type Chunk, type Licence, type Source, isQuotable } from "./types";
import { countWords, words } from "./text";

/**
 * Licence enforcement at generation time.
 *
 * Filtering the corpus at ingest is not enough. Two things can still go
 * wrong once a draft exists: the model can quote a chunk further than the
 * licence allows, and it can quote a book it was never given — from its own
 * memory of it — and attribute it to us. Both are caught here, by comparing
 * the generated text against the chunks that were actually in the prompt.
 *
 * The rule the checks implement: every quotation in the output must appear,
 * word for word, in a retrieved chunk whose licence allows quoting, and
 * within the word limit recorded for that source.
 */

/** A run of words the output shares with a retrieved chunk. */
export interface VerbatimQuote {
  chunkId: string;
  sourceSlug: string;
  licence: Licence;
  words: number;
  text: string;
}

export type ViolationKind =
  | "not-quotable"
  | "no-limit-recorded"
  | "over-limit"
  | "ungrounded-quotation";

export interface LicenceViolation {
  kind: ViolationKind;
  /** Absent for an ungrounded quotation: by definition it matched no chunk. */
  sourceSlug?: string;
  licence?: Licence;
  words: number;
  text: string;
  detail: string;
}

export class LicenceViolationError extends Error {
  readonly violations: LicenceViolation[];
  constructor(violations: LicenceViolation[]) {
    super(`${violations.length} licence violation(s): ${violations.map((v) => v.kind).join(", ")}`);
    this.name = "LicenceViolationError";
    this.violations = violations;
  }
}

/** Shortest run of shared words treated as a quotation rather than a coincidence. */
export const MIN_QUOTE_WORDS = 8;

/**
 * Words for comparison: lower case, footnote markers dropped, apostrophes of
 * every kind removed, all other punctuation turned to spaces. The World English Bible writes "Don’t"
 * with a curly apostrophe and models usually type "Don't"; comparing them as
 * written flagged a correct quotation as invented.
 */
function tokens(text: string): string[] {
  return words(
    text
      .toLowerCase()
      // Footnote markers are the editor's, not the author's: "help me,(1) for
      // many thoughts" quoted without its "(1)" is still a faithful quotation.
      .replace(/\(\d{1,3}\)|\[\d{1,3}\]/g, " ")
      .replace(/['\u2018\u2019`]/g, "")
      .replace(/[^\p{L}\p{N}\s]/gu, " "),
  );
}

function shingleSet(text: string, n: number): Set<string> {
  const parts = tokens(text);
  const set = new Set<string>();
  for (let i = 0; i + n <= parts.length; i++) set.add(parts.slice(i, i + n).join(" "));
  return set;
}

/**
 * Every run of `minWords` or more consecutive words the output shares with a
 * retrieved chunk. Comparison is on lower-cased, punctuation-stripped words,
 * so re-punctuating a sentence does not hide it.
 */
export function findVerbatimQuotes(
  output: string,
  chunks: Chunk[],
  minWords = MIN_QUOTE_WORDS,
): VerbatimQuote[] {
  const outputWords = tokens(output);
  const quotes: VerbatimQuote[] = [];
  for (const chunk of chunks) {
    const shingles = shingleSet(chunk.text, minWords);
    if (!shingles.size) continue;
    let i = 0;
    while (i + minWords <= outputWords.length) {
      if (!shingles.has(outputWords.slice(i, i + minWords).join(" "))) { i++; continue; }
      // Extend the run one word at a time for as long as it still matches.
      let end = i + minWords;
      while (
        end < outputWords.length &&
        shingles.has(outputWords.slice(end - minWords + 1, end + 1).join(" "))
      ) end++;
      quotes.push({
        chunkId: chunk.id,
        sourceSlug: chunk.sourceSlug,
        licence: chunk.licence,
        words: end - i,
        text: outputWords.slice(i, end).join(" "),
      });
      i = end;
    }
  }
  return quotes;
}

/**
 * Text inside double quotes, straight or curly, and inside markdown
 * blockquotes. Curly quotes matter most: they are what the model writes, and
 * a first version of this matched only straight ones, so an invented
 * quotation in curly quotes would have gone unchecked.
 */
export function quotedSpans(output: string): string[] {
  const spans: string[] = [];
  for (const match of output.matchAll(/[\u201c"]([^\u201c\u201d"]{12,})[\u201d"]/g)) {
    spans.push(match[1].trim());
  }
  for (const line of output.split("\n")) {
    const quote = /^\s*>\s?(.{12,})$/.exec(line);
    if (quote) spans.push(quote[1].trim());
  }
  return spans;
}

/**
 * The whole check. `sources` supplies the quoting terms for the `licensed`
 * tier; a licensed source with no recorded limit may not be quoted at all,
 * because "within the terms recorded in the manifest" cannot be satisfied by
 * terms nobody recorded.
 */
export function checkLicence(
  output: string,
  chunks: Chunk[],
  sources: Pick<Source, "slug" | "quoteMaxWords">[] = [],
): LicenceViolation[] {
  const limits = new Map(sources.map((s) => [s.slug, s.quoteMaxWords]));
  const violations: LicenceViolation[] = [];
  const quotes = findVerbatimQuotes(output, chunks);

  for (const quote of quotes) {
    if (!isQuotable(quote.licence)) {
      violations.push({
        kind: "not-quotable",
        sourceSlug: quote.sourceSlug,
        licence: quote.licence,
        words: quote.words,
        text: quote.text,
        detail: `${quote.sourceSlug} is ${quote.licence}; its text may never be quoted.`,
      });
    }
  }

  // The `licensed` tier is a total per source per answer, not per quotation:
  // ten quotes of nine words each is still a long extract.
  const quotedPerSource = new Map<string, number>();
  for (const quote of quotes) {
    if (quote.licence !== "licensed") continue;
    quotedPerSource.set(quote.sourceSlug, (quotedPerSource.get(quote.sourceSlug) ?? 0) + quote.words);
  }
  for (const [slug, total] of quotedPerSource) {
    const limit = limits.get(slug);
    if (limit === undefined || limit === null) {
      violations.push({
        kind: "no-limit-recorded",
        sourceSlug: slug,
        licence: "licensed",
        words: total,
        text: "",
        detail: `${slug} is licensed but sources/manifest.json records no quoteMaxWords, so nothing may be quoted from it.`,
      });
      continue;
    }
    if (total > limit) {
      violations.push({
        kind: "over-limit",
        sourceSlug: slug,
        licence: "licensed",
        words: total,
        text: "",
        detail: `${total} words quoted from ${slug}; the manifest allows ${limit}.`,
      });
    }
  }

  // A quotation that matches no retrieved chunk came from somewhere else —
  // most likely the model's memory of an in-copyright book it was only ever
  // given a title for.
  for (const span of quotedSpans(output)) {
    if (countWords(span) < MIN_QUOTE_WORDS) continue;
    const grounded = chunks.some((chunk) =>
      tokens(chunk.text).join(" ").includes(tokens(span).join(" ")),
    );
    if (grounded) continue;
    violations.push({
      kind: "ungrounded-quotation",
      words: countWords(span),
      text: span,
      detail: "Quoted text that appears in no retrieved chunk. Nothing may be quoted from memory.",
    });
  }

  return violations;
}

/** Throws unless the output is clean. Used where a draft must not be written. */
export function assertLicenceClean(
  output: string,
  chunks: Chunk[],
  sources: Pick<Source, "slug" | "quoteMaxWords">[] = [],
): void {
  const violations = checkLicence(output, chunks, sources);
  if (violations.length) throw new LicenceViolationError(violations);
}

/**
 * The chunks a generation may see. Nothing outside the quotable tiers should
 * ever reach a prompt; the database cannot store a reference-only chunk, and
 * this is the same guarantee one layer up, where it is visible in a test.
 */
export function quotableOnly<T extends { licence: Licence }>(chunks: T[]): T[] {
  return chunks.filter((chunk) => isQuotable(chunk.licence));
}

/**
 * How an in-copyright book may be referred to: title, author, year, and no
 * text. This is the only shape a `reference-only` source appears in.
 */
export function pointerCitation(source: Pick<Source, "title" | "author" | "year">): string {
  const parts = [source.author, source.title].filter(Boolean).join(", ");
  return source.year ? `${parts} (${source.year})` : parts;
}
