import { TtlCache } from "./cache";
import { type RpcClient, anonRpc } from "./db";
import { type ScriptureRef, formatRef, parseReferences } from "./references";
import { sha256 } from "./text";
import { type ThemeMap, planScripture } from "./themes";
import type { ScripturePassage } from "./types";

/**
 * Scripture lookup for the live prayer route.
 *
 * This exists to stop one failure: a beautiful prayer citing a verse that
 * does not exist, or that does not say what it is cited for. The route passes
 * real passages into the prompt and tells the model to cite only those.
 *
 * Which passages: the references the person typed, then the passages chosen
 * for the one or two situations their words describe (grief, anxiety, fear,
 * shame, loneliness...; see content/scripture/themes.json), or the safety
 * passages when crisis language is present, or a gentle default set. Every
 * one is looked up exactly by book, chapter and verse. There is no search:
 * keyword search over the Bible matched words rather than situations, and
 * offered genealogies to the grieving.
 *
 * Privacy. The route's promise is that what somebody types is never logged or
 * persisted, and that includes this lookup. The message never leaves the
 * process; what reaches Postgres is a short list of references. Results are
 * cached in memory only, under a hash of that list, for ten minutes.
 */

export const DEFAULT_SCRIPTURE_LIMIT = 5;
/** search_scripture's own ceiling. A reference can span two chunks, so ask for all of them. */
const LOOKUP_ROWS = 10;
const CACHE_ENTRIES = 200;
const CACHE_TTL_MS = 10 * 60 * 1000;

interface ScriptureRow {
  id: string;
  source_slug: string;
  source_title: string;
  ref: string | null;
  book: string;
  chapter_num: number;
  verse_start: number;
  verse_end: number;
  text: string;
  matched_by: "reference" | "search";
}

export interface ScriptureSearchOptions {
  /** 3-5 passages is the window the prompt is written for. */
  limit?: number;
  /** Defaults to the anon client; null means "not configured", not an error. */
  client?: RpcClient | null;
  cache?: TtlCache<ScripturePassage[]> | null;
  now?: () => number;
  /** The route's crisis detection. When true, only the safety passages are offered. */
  crisis?: boolean;
  /** Test seam: a different situation map. */
  map?: ThemeMap;
}

export class ScriptureSearchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScriptureSearchError";
  }
}

const defaultCache = new TtlCache<ScripturePassage[]>(CACHE_ENTRIES, CACHE_TTL_MS);

/** Test seam. Also called by nothing in production: the cache is per process. */
export function resetScriptureCache(): void {
  defaultCache.clear();
}

/**
 * The cache key: a hash of the references to be looked up, in order. Many
 * different messages about grief share one entry, which is the point, and
 * nothing in the key came from the message's words.
 */
export async function scriptureCacheKey(refs: string[], limit: number): Promise<string> {
  return sha256(`${limit}|${refs.join(",")}`);
}

function toPassage(row: ScriptureRow): ScripturePassage {
  const ref =
    row.ref ??
    formatRef({
      book: row.book,
      chapter: row.chapter_num,
      verseStart: row.verse_start,
      verseEnd: row.verse_end,
    });
  return {
    id: row.id,
    sourceSlug: row.source_slug,
    sourceTitle: row.source_title,
    ref,
    book: row.book,
    chapter: row.chapter_num,
    verseStart: row.verse_start,
    verseEnd: row.verse_end,
    text: row.text,
    matchedBy: row.matched_by,
  };
}

function covers(passage: ScripturePassage, ref: ScriptureRef): boolean {
  if (passage.book.toLowerCase() !== ref.book.toLowerCase() || passage.chapter !== ref.chapter) return false;
  if (ref.verseStart === null) return true;
  const end = ref.verseEnd ?? ref.verseStart;
  return ref.verseStart <= passage.verseEnd && end >= passage.verseStart;
}

/**
 * Passages for a piece of free text, most relevant first. Empty when Supabase
 * is not configured or the Bible is not ingested, which is a normal state and
 * not an error: the prayer is then written with no references rather than
 * invented ones.
 */
export async function searchScripture(
  input: string,
  options: ScriptureSearchOptions = {},
): Promise<ScripturePassage[]> {
  const limit = Math.max(1, Math.min(options.limit ?? DEFAULT_SCRIPTURE_LIMIT, 10));
  const client = options.client === undefined ? anonRpc() : options.client;
  if (!client) return [];

  const plan = planScripture(input, { crisis: options.crisis, map: options.map });
  if (!plan.refs.length) return [];
  const requested = plan.refs.map(formatRef);

  const cache = options.cache === undefined ? defaultCache : options.cache;
  const now = options.now ?? Date.now;
  const key = cache ? await scriptureCacheKey(requested, limit) : "";
  if (cache) {
    const hit = cache.get(key, now());
    if (hit) return hit;
  }

  const { data, error } = await client.rpc<ScriptureRow[]>("search_scripture", {
    terms: null,
    refs: plan.refs.map((ref) => ({
      book: ref.book,
      chapter: ref.chapter,
      verseStart: ref.verseStart,
      verseEnd: ref.verseEnd,
    })),
    match_count: LOOKUP_ROWS,
  });
  if (error) throw new ScriptureSearchError(`search_scripture failed: ${error.message}`);

  // The database returns whole chunks in canonical order. Offer exactly the
  // verses each reference asked for, in the order the plan chose them,
  // explicit references first.
  const chunks = (data ?? []).map(toPassage);
  const passages: ScripturePassage[] = [];
  const offered = new Set<string>();
  for (const ref of plan.refs) {
    for (const passage of excerpt(ref, chunks)) {
      if (offered.has(passage.ref) || passages.length >= limit) continue;
      offered.add(passage.ref);
      passages.push(passage);
    }
  }
  cache?.set(key, passages, now());
  return passages;
}

/**
 * The verses of a chunk, keyed by number. Chunk text reads "6 In nothing be
 * anxious... 7 And the peace of God..."; only the expected sequence of verse
 * numbers is trusted as markers, so a number inside a verse ("12 baskets")
 * is not mistaken for one.
 */
export function versesOf(passage: Pick<ScripturePassage, "verseStart" | "verseEnd" | "text">): Map<number, string> {
  const verses = new Map<number, string>();
  const text = passage.text;
  let start = text.startsWith(`${passage.verseStart} `) ? 0 : -1;
  if (start < 0) return verses;
  for (let verse = passage.verseStart; verse <= passage.verseEnd; verse++) {
    const bodyStart = start + String(verse).length + 1;
    const next = verse < passage.verseEnd ? text.indexOf(` ${verse + 1} `, bodyStart) : -1;
    const end = next < 0 ? text.length : next;
    verses.set(verse, text.slice(bodyStart, end).trim());
    if (next < 0) break;
    start = next + 1;
  }
  return verses;
}

/**
 * Exactly the verses a reference names, cut from whichever chunks hold them:
 * a request for Psalm 34:18 offers verse 18, not the five verses its chunk
 * happens to contain, and Philippians 4:6-7 is put back together across the
 * chunk boundary between its two verses. A whole-chapter reference offers
 * the chunks as they are.
 */
export function excerpt(ref: ScriptureRef, chunks: ScripturePassage[]): ScripturePassage[] {
  const holding = chunks.filter((chunk) => covers(chunk, ref));
  if (!holding.length) return [];
  if (ref.verseStart === null) return holding;
  const wantedEnd = ref.verseEnd ?? ref.verseStart;
  const found: [number, string][] = [];
  for (const chunk of holding) {
    for (const [verse, body] of versesOf(chunk)) {
      if (verse >= ref.verseStart && verse <= wantedEnd) found.push([verse, body]);
    }
  }
  if (!found.length) return holding;
  found.sort((a, b) => a[0] - b[0]);
  const first = holding[0];
  const verseStart = found[0][0];
  const verseEnd = found[found.length - 1][0];
  return [
    {
      ...first,
      ref: formatRef({ book: first.book, chapter: first.chapter, verseStart, verseEnd }),
      verseStart,
      verseEnd,
      // One verse reads as a sentence; a range keeps its verse numbers.
      text: found.length === 1 ? found[0][1] : found.map(([verse, body]) => `${verse} ${body}`).join(" "),
      matchedBy: "reference",
    },
  ];
}

/**
 * Is a reference the model wrote covered by a passage it was given?
 *
 * The prompt says to cite only from the list. This is the part that does not
 * depend on the model having listened: a reference must fall entirely inside
 * a passage the model was shown, or it is dropped before it reaches anybody.
 * Citing verse 7 of a 6-7 passage is fine; citing 6-9, or the whole chapter,
 * claims verses the model never saw.
 */
export function referenceIsGrounded(reference: string, passages: ScripturePassage[]): boolean {
  const [ref] = parseReferences(reference, 1);
  if (!ref || ref.verseStart === null) return false;
  const end = ref.verseEnd ?? ref.verseStart;
  return passages.some(
    (passage) =>
      passage.book.toLowerCase() === ref.book.toLowerCase() &&
      passage.chapter === ref.chapter &&
      ref.verseStart! >= passage.verseStart &&
      end <= passage.verseEnd,
  );
}

/** The subset of `references` that the retrieved passages actually support. */
export function groundedReferences(references: string[], passages: ScripturePassage[]): string[] {
  return references.filter((reference) => referenceIsGrounded(reference, passages));
}

/** "Philippians 4:6-7 — In nothing be anxious…", one per line, for the prompt. */
export function formatPassages(passages: ScripturePassage[]): string {
  return passages.map((passage) => `${passage.ref} — ${passage.text}`).join("\n\n");
}
