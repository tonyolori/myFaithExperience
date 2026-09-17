import { TtlCache } from "./cache";
import { type RpcClient, anonRpc } from "./db";
import { formatRef, parseReferences } from "./references";
import { ftsQuery, normaliseQuery, searchTerms, sha256 } from "./text";
import type { ScripturePassage } from "./types";

/**
 * Scripture lookup for the live prayer route.
 *
 * This exists to stop one failure: a beautiful prayer citing a verse that
 * does not exist, or that does not say what it is cited for. The route now
 * passes real passages into the prompt and tells the model to cite only
 * those.
 *
 * No embeddings are involved. The Bible is a small, lexically rich corpus
 * where keyword search works well, and an explicit reference resolves by
 * lookup. That removes an API dependency, a model load and a round trip from
 * the request path.
 *
 * Privacy. The route's promise is that what somebody types is never logged or
 * persisted, and that includes retrieval. What leaves this process is a list
 * of stopword-stripped search terms, capped, and any explicit references —
 * never the message. Results are cached in memory only, under a hash of those
 * terms, for ten minutes.
 */

export const DEFAULT_SCRIPTURE_LIMIT = 5;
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
  /** 3–5 passages is the window the prompt is written for. */
  limit?: number;
  /** Defaults to the anon client; null means "not configured", not an error. */
  client?: RpcClient | null;
  cache?: TtlCache<ScripturePassage[]> | null;
  now?: () => number;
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
 * The cache key: a hash of the sorted search terms and the references. Not
 * the message, and not reversible into it — two different messages about
 * sleepless nights share a key, which is the point.
 */
export async function scriptureCacheKey(terms: string[], refs: string[], limit: number): Promise<string> {
  return sha256(`${limit}|${normaliseQuery(terms)}|${[...refs].sort().join(",")}`);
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

/**
 * Passages for a piece of free text: explicit references first, then
 * full-text hits. Returns an empty list when Supabase is not configured or
 * when the corpus holds no scripture yet, which is a normal state and not an
 * error — the prayer is then written with no references at all rather than
 * with invented ones.
 */
export async function searchScripture(
  input: string,
  options: ScriptureSearchOptions = {},
): Promise<ScripturePassage[]> {
  const limit = Math.max(1, Math.min(options.limit ?? DEFAULT_SCRIPTURE_LIMIT, 10));
  const client = options.client === undefined ? anonRpc() : options.client;
  if (!client) return [];

  const refs = parseReferences(input);
  const terms = searchTerms(input);
  if (!refs.length && !terms.length) return [];

  const cache = options.cache === undefined ? defaultCache : options.cache;
  const now = options.now ?? Date.now;
  const key = cache ? await scriptureCacheKey(terms, refs.map(formatRef), limit) : "";
  if (cache) {
    const hit = cache.get(key, now());
    if (hit) return hit;
  }

  const { data, error } = await client.rpc<ScriptureRow[]>("search_scripture", {
    terms: ftsQuery(input),
    refs: refs.map((ref) => ({
      book: ref.book,
      chapter: ref.chapter,
      verseStart: ref.verseStart,
      verseEnd: ref.verseEnd,
    })),
    match_count: limit,
  });
  if (error) throw new ScriptureSearchError(`search_scripture failed: ${error.message}`);

  const passages = (data ?? []).map(toPassage);
  cache?.set(key, passages, now());
  return passages;
}
