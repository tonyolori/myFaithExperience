// @vitest-environment node
import { describe, expect, it } from "vitest";
import { RRF_K, diversify, rrfFuse, search, searchByText, toChunk } from "@/lib/retrieval/search";
import { QUOTABLE_LICENCES } from "@/lib/retrieval/types";
import { chunkRow, fakeRpc } from "@/tests/fakes/fakeRetrieval";

const chunks = (n: number, prefix: string) =>
  Array.from({ length: n }, (_, i) => toChunk(chunkRow({ id: `${prefix}-${i}` })));

describe("rrfFuse", () => {
  it("ranks a chunk both retrievers found above one that only led a single list", () => {
    const vector = chunks(3, "v");
    const text = chunks(3, "t");
    // v-1 is second in the vector list and first in the text list.
    text[0] = vector[1];
    const fused = rrfFuse([
      { name: "vector", chunks: vector },
      { name: "text", chunks: text },
    ]);
    expect(fused[0].id).toBe("v-1");
    expect(fused[0].matchedBy).toBe("both");
    expect(fused[0].ranks).toEqual({ vector: 2, text: 1 });
    expect(fused[0].score).toBeCloseTo(1 / (RRF_K + 2) + 1 / (RRF_K + 1));
  });

  it("scores only by position, never by the retriever's own number", () => {
    const fused = rrfFuse([{ name: "vector", chunks: chunks(2, "v") }]);
    expect(fused[0].score).toBeCloseTo(1 / (RRF_K + 1));
    expect(fused[1].score).toBeCloseTo(1 / (RRF_K + 2));
  });

  it("honours the limit", () => {
    expect(rrfFuse([{ name: "text", chunks: chunks(9, "t") }], { limit: 6 })).toHaveLength(6);
  });
});

describe("search", () => {
  it("asks both retrievers for 30 candidates and returns the fused top slice", async () => {
    const client = fakeRpc({
      match_chunks_by_embedding: [chunkRow({ id: "a" }), chunkRow({ id: "b" })],
      match_chunks_by_text: [chunkRow({ id: "b" }), chunkRow({ id: "c" })],
    });
    const results = await search("Is it okay to doubt God?", {
      client,
      embedQuery: async () => [0.1, 0.2],
      limit: 2,
    });
    expect(client.calls.map((c) => c.fn).sort()).toEqual([
      "match_chunks_by_embedding",
      "match_chunks_by_text",
    ]);
    expect(client.calls[0].args.match_count).toBe(30);
    expect(results).toHaveLength(2);
    expect(results[0].id).toBe("b");
    expect(results[0].sourceTitle).toBe("The Practice of the Presence of God");
  });

  it("filters to the quotable tiers unless told otherwise", async () => {
    const client = fakeRpc({});
    await search("doubt", { client, embedQuery: async () => [0] });
    for (const call of client.calls) {
      expect(call.args.licences).toEqual([...QUOTABLE_LICENCES]);
    }
  });

  it("sends the full-text side an OR query, not the sentence", async () => {
    const client = fakeRpc({});
    await search("Is it okay to doubt God when everything feels quiet?", {
      client,
      embedQuery: async () => [0],
    });
    const text = client.calls.find((c) => c.fn === "match_chunks_by_text");
    expect(text?.args.query_text).toBe("okay or doubt or god or everything or quiet");
  });

  it("surfaces a database error rather than returning nothing", async () => {
    const client = fakeRpc({ match_chunks_by_text: { error: "relation does not exist" } });
    await expect(searchByText("doubt", { client })).rejects.toThrow(/relation does not exist/);
  });
});

describe("searchByText", () => {
  it("never asks for an embedding", async () => {
    const client = fakeRpc({ match_chunks_by_text: [chunkRow({ id: "a" })] });
    const results = await searchByText("doubt", { client });
    expect(client.calls.map((c) => c.fn)).toEqual(["match_chunks_by_text"]);
    expect(results[0].matchedBy).toBe("text");
  });
});

describe("diversify", () => {
  const fused = (sources: string[]) =>
    rrfFuse([
      {
        name: "vector",
        chunks: sources.map((source, i) => toChunk(chunkRow({ id: `${source}-${i}`, source_id: source, source_slug: source }))),
      },
    ]);

  it("lets no source take more than its share while others have candidates", () => {
    const picked = diversify(fused(["spurgeon", "spurgeon", "spurgeon", "spurgeon", "spurgeon", "bible", "lawrence"]), 5, 3);
    expect(picked.map((c) => c.sourceSlug)).toEqual(["spurgeon", "spurgeon", "spurgeon", "bible", "lawrence"]);
  });

  it("keeps the best-first order among what it picks", () => {
    const picked = diversify(fused(["bible", "spurgeon", "spurgeon", "spurgeon", "spurgeon", "lawrence"]), 4, 2);
    expect(picked.map((c) => c.id)).toEqual(["bible-0", "spurgeon-1", "spurgeon-2", "lawrence-5"]);
  });

  it("fills from the capped source when nothing else is left", () => {
    const picked = diversify(fused(["spurgeon", "spurgeon", "spurgeon", "spurgeon", "bible"]), 5, 2);
    expect(picked).toHaveLength(5);
    expect(picked.filter((c) => c.sourceSlug === "spurgeon")).toHaveLength(4);
  });
});
