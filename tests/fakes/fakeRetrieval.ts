import type { RpcClient, RpcResult } from "@/lib/retrieval/db";
import type { Chunk, Licence } from "@/lib/retrieval/types";

/** A fake `search_*` RPC surface that records every call it is given. */
export interface FakeRpc extends RpcClient {
  calls: { fn: string; args: Record<string, unknown> }[];
}

export function fakeRpc(
  responses: Record<string, unknown[] | { error: string }>,
): FakeRpc {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  return {
    calls,
    rpc<T>(fn: string, args: Record<string, unknown> = {}): PromiseLike<RpcResult<T>> {
      calls.push({ fn, args });
      const response = responses[fn];
      if (response && !Array.isArray(response)) {
        return Promise.resolve({ data: null, error: { message: response.error } });
      }
      return Promise.resolve({ data: (response ?? []) as T, error: null });
    },
  };
}

let counter = 0;

/** A chunk as `match_chunks_by_*` returns it, before toChunk(). */
export function chunkRow(overrides: Partial<Record<string, unknown>> = {}) {
  counter += 1;
  return {
    id: `chunk-${counter}`,
    source_id: "source-1",
    source_slug: "brother-lawrence-practice",
    source_title: "The Practice of the Presence of God",
    source_author: "Brother Lawrence",
    chapter: "Letter 4",
    section: null,
    ref: "Letter 4",
    book: null,
    chapter_num: null,
    verse_start: null,
    verse_end: null,
    text: "He was more united to God in his ordinary occupations than when he left them for devotion.",
    licence: "public-domain" as Licence,
    token_count: 20,
    ...overrides,
  };
}

/** A chunk in the shape the licence checks and the prompt builder take. */
export function chunk(overrides: Partial<Chunk> = {}): Chunk {
  counter += 1;
  return {
    id: `chunk-${counter}`,
    sourceId: "source-1",
    sourceSlug: "brother-lawrence-practice",
    sourceTitle: "The Practice of the Presence of God",
    sourceAuthor: "Brother Lawrence",
    chapter: "Letter 4",
    section: null,
    ref: "Letter 4",
    book: null,
    chapterNum: null,
    verseStart: null,
    verseEnd: null,
    text: "He was more united to God in his ordinary occupations than when he left them for devotion.",
    licence: "public-domain",
    tokenCount: 20,
    ...overrides,
  };
}

export function scriptureRow(overrides: Partial<Record<string, unknown>> = {}) {
  counter += 1;
  return {
    id: `verse-${counter}`,
    source_slug: "web-bible",
    source_title: "World English Bible",
    ref: "Philippians 4:6-7",
    book: "Philippians",
    chapter_num: 4,
    verse_start: 6,
    verse_end: 7,
    text: "6 In nothing be anxious. 7 And the peace of God will guard your hearts.",
    matched_by: "reference" as const,
    ...overrides,
  };
}
