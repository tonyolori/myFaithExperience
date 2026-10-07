import { type RpcClient, serviceRpc } from "./db";
import { ftsQuery } from "./text";
import {
  type Chunk,
  type Licence,
  type MatchedBy,
  type RetrievedChunk,
  QUOTABLE_LICENCES,
} from "./types";

/**
 * Hybrid search over the corpus.
 *
 * Pure vector search is weak exactly where this corpus is strongest: proper
 * nouns, book and chapter names, scripture references, the particular
 * phrasing of a psalm. Pure keyword search misses the question asked in
 * different words from the answer. So both run, over the same chunks, and
 * their rankings are fused.
 *
 * Reciprocal rank fusion is used rather than score blending because the two
 * scores are not comparable: cosine similarity and ts_rank_cd have different
 * scales and distributions, and a weighted sum of them is a number with no
 * meaning. RRF only reads positions.
 */

export const RRF_K = 60;
export const DEFAULT_CANDIDATES = 30;
export const DEFAULT_LIMIT = 8;
/**
 * No one source may take more than this many places, while others have
 * candidates. Spurgeon's *Morning and Evening* is 1,504 chunks of devotional
 * prose about faith, doubt and prayer; uncapped, it filled all eight places
 * for "Can someone have real doubts and still have faith?" and the Bible's
 * "I believe; help my unbelief" never appeared.
 */
export const DEFAULT_MAX_PER_SOURCE = 3;

interface ChunkRow {
  id: string;
  source_id: string;
  source_slug: string;
  source_title: string;
  source_author: string | null;
  chapter: string | null;
  section: string | null;
  ref: string | null;
  book: string | null;
  chapter_num: number | null;
  verse_start: number | null;
  verse_end: number | null;
  text: string;
  licence: Licence;
  token_count: number;
  similarity?: number;
  rank?: number;
}

export function toChunk(row: ChunkRow): Chunk {
  return {
    id: row.id,
    sourceId: row.source_id,
    sourceSlug: row.source_slug,
    sourceTitle: row.source_title,
    sourceAuthor: row.source_author,
    chapter: row.chapter,
    section: row.section,
    ref: row.ref,
    book: row.book,
    chapterNum: row.chapter_num,
    verseStart: row.verse_start,
    verseEnd: row.verse_end,
    text: row.text,
    licence: row.licence,
    tokenCount: row.token_count,
  };
}

export class RetrievalError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "RetrievalError";
  }
}

export interface SearchOptions {
  /** How many chunks to return. The brief's window is 6–10. */
  limit?: number;
  vectorCandidates?: number;
  textCandidates?: number;
  /** Defaults to the quotable tiers: nothing else may reach a prompt. */
  licences?: readonly Licence[];
  sourceIds?: string[];
  client?: RpcClient;
  /** Injected so tests and the evals do not load a 2 GB model. */
  embedQuery?: (query: string) => Promise<number[]>;
  /** Places any one source may take; see DEFAULT_MAX_PER_SOURCE. */
  maxPerSource?: number;
}

/**
 * Fuses ranked lists by reciprocal rank: an item's score is the sum over the
 * lists that found it of 1/(k + rank). k = 60 is the constant from the
 * original TREC work; it damps the difference between the top few positions
 * so that agreement between the two retrievers counts for more than being
 * first in one of them.
 */
export function rrfFuse(
  lists: { name: "vector" | "text"; chunks: Chunk[] }[],
  options: { k?: number; limit?: number } = {},
): RetrievedChunk[] {
  const k = options.k ?? RRF_K;
  const byId = new Map<string, RetrievedChunk>();
  for (const list of lists) {
    list.chunks.forEach((chunk, index) => {
      const rank = index + 1;
      const existing = byId.get(chunk.id);
      if (existing) {
        existing.score += 1 / (k + rank);
        existing.ranks[list.name] = rank;
        existing.matchedBy = "both";
        return;
      }
      byId.set(chunk.id, {
        ...chunk,
        score: 1 / (k + rank),
        matchedBy: list.name as MatchedBy,
        ranks: { [list.name]: rank },
      });
    });
  }
  const fused = [...byId.values()].sort(
    (a, b) => b.score - a.score || bestRank(a) - bestRank(b) || a.id.localeCompare(b.id),
  );
  return options.limit ? fused.slice(0, options.limit) : fused;
}

/**
 * The fused list, best first, with no source taking more than
 * `maxPerSource` places. If the other sources run out of candidates, the
 * places held back are filled from the capped source after all, still in
 * score order: diversity is preferred, never forced at the cost of results.
 */
export function diversify(
  chunks: RetrievedChunk[],
  limit: number,
  maxPerSource = DEFAULT_MAX_PER_SOURCE,
): RetrievedChunk[] {
  const picked: RetrievedChunk[] = [];
  const heldBack: RetrievedChunk[] = [];
  const perSource = new Map<string, number>();
  for (const chunk of chunks) {
    if (picked.length >= limit) break;
    const taken = perSource.get(chunk.sourceId) ?? 0;
    if (taken < maxPerSource) {
      picked.push(chunk);
      perSource.set(chunk.sourceId, taken + 1);
    } else {
      heldBack.push(chunk);
    }
  }
  for (const chunk of heldBack) {
    if (picked.length >= limit) break;
    picked.push(chunk);
  }
  return picked;
}

function bestRank(chunk: RetrievedChunk): number {
  return Math.min(chunk.ranks.vector ?? Infinity, chunk.ranks.text ?? Infinity);
}

async function rpc<T>(client: RpcClient, fn: string, args: Record<string, unknown>): Promise<T[]> {
  const { data, error } = await client.rpc<T[]>(fn, args);
  if (error) throw new RetrievalError(`${fn} failed: ${error.message}`);
  return data ?? [];
}

/** The default query embedder: the local model, loaded on first use. */
export async function localEmbedQuery(query: string): Promise<number[]> {
  const { getEmbedder } = await import("./embed");
  const embedder = await getEmbedder();
  const [vector] = await embedder.embed([query], "query");
  return vector;
}

/**
 * Vector similarity and full text over the same chunks, fused.
 *
 * Returns chunks with their full metadata, because every citation downstream
 * is built from this metadata and never from what the model writes.
 */
export async function search(query: string, options: SearchOptions = {}): Promise<RetrievedChunk[]> {
  const client = options.client ?? serviceRpc();
  const licences = [...(options.licences ?? QUOTABLE_LICENCES)];
  const filters = {
    licences,
    source_ids: options.sourceIds ?? null,
  };
  const embedQuery = options.embedQuery ?? localEmbedQuery;

  const vector = await embedQuery(query);
  const [vectorRows, textRows] = await Promise.all([
    rpc<ChunkRow>(client, "match_chunks_by_embedding", {
      query_embedding: vector,
      match_count: options.vectorCandidates ?? DEFAULT_CANDIDATES,
      ...filters,
    }),
    rpc<ChunkRow>(client, "match_chunks_by_text", {
      query_text: ftsQuery(query),
      match_count: options.textCandidates ?? DEFAULT_CANDIDATES,
      ...filters,
    }),
  ]);

  const fused = rrfFuse([
    { name: "vector", chunks: vectorRows.map(toChunk) },
    { name: "text", chunks: textRows.map(toChunk) },
  ]);
  return diversify(fused, options.limit ?? DEFAULT_LIMIT, options.maxPerSource);
}

/** Full-text only, for the paths that must not pay for an embedding call. */
export async function searchByText(
  query: string,
  options: Omit<SearchOptions, "embedQuery" | "vectorCandidates"> = {},
): Promise<RetrievedChunk[]> {
  const client = options.client ?? serviceRpc();
  const rows = await rpc<ChunkRow>(client, "match_chunks_by_text", {
    query_text: ftsQuery(query),
    match_count: options.textCandidates ?? DEFAULT_CANDIDATES,
    licences: [...(options.licences ?? QUOTABLE_LICENCES)],
    source_ids: options.sourceIds ?? null,
  });
  return rrfFuse([{ name: "text", chunks: rows.map(toChunk) }], { limit: options.limit ?? DEFAULT_LIMIT });
}
