// @vitest-environment node
import { describe, expect, it } from "vitest";
import { mergeRouted, retrieve, routeNotes } from "@/lib/authoring/retrieve";
import type { RetrievedChunk } from "@/lib/retrieval/types";
import { chunk, chunkRow, fakeRpc } from "@/tests/fakes/fakeRetrieval";

const at = (id: string, overrides = {}): RetrievedChunk => ({
  ...chunk({ id, ...overrides }),
  score: 0.1,
  matchedBy: "both",
  ranks: {},
});

const NOTES = [
  { title: "Finding Salaam training manual", keywords: ["islam*", "muslim*", "mecca", "quran*"] },
  { title: "Rest for the weary", keywords: ["rest", "weary", "tired"] },
];

describe("routeNotes", () => {
  it("sends a question to the notes whose keywords it uses, strongest first", () => {
    expect(routeNotes("Do Muslims and the Quran say Jesus died? I'm tired of arguing.", NOTES)).toEqual([
      { title: "Finding Salaam training manual", matched: ["muslim*", "quran*"] },
      { title: "Rest for the weary", matched: ["tired"] },
    ]);
    expect(routeNotes("How do I forgive my brother?", NOTES)).toEqual([]);
  });
});

describe("mergeRouted", () => {
  const general = ["a", "b", "c", "d", "e"].map((id) => at(id));

  it("keeps a routed passage where search ranked it, and appends the rest over the weakest results", () => {
    const routed = [at("c", { keywords: ["mecca"] }), at("x", { keywords: ["mecca"] })];
    const merged = mergeRouted(general, routed, 4);
    expect(merged.map((c) => c.id)).toEqual(["a", "b", "c", "x"]);
    expect(merged[2].keywords).toEqual(["mecca"]);
  });

  it("changes nothing when nothing is routed", () => {
    expect(mergeRouted(general, [], 5).map((c) => c.id)).toEqual(["a", "b", "c", "d", "e"]);
  });
});

describe("retrieve", () => {
  it("looks inside the notes source for the routed note's passages, embedding the question once", async () => {
    const manualRow = chunkRow({
      id: "salaam-1",
      source_id: "notes-source",
      source_slug: "myfaithexperience-notes",
      chapter: "Finding Salaam training manual",
      section: "2.2.4 Five Pillars of Faith",
    });
    const client = fakeRpc({ match_chunks_by_text: [chunkRow({ id: "spurgeon" }), manualRow] });
    let embeds = 0;
    const { chunks, routes } = await retrieve("Why do Muslims go to Mecca?", {
      client,
      limit: 1,
      notes: NOTES,
      notesSourceId: "notes-source",
      embedQuery: async () => {
        embeds += 1;
        return [0];
      },
    });
    expect(routes).toEqual([{ title: "Finding Salaam training manual", matched: ["muslim*", "mecca"] }]);
    expect(chunks.map((c) => c.id)).toEqual(["salaam-1"]);
    expect(chunks[0].keywords).toEqual(["muslim*", "mecca"]);
    expect(client.calls.filter((c) => c.fn === "match_chunks_by_text")[1].args.source_ids).toEqual(["notes-source"]);
    expect(embeds).toBe(1);
  });

  it("routes nothing until the notes have been ingested", async () => {
    const client = fakeRpc({ match_chunks_by_text: [chunkRow({ id: "only" })] });
    const result = await retrieve("Why Mecca?", { client, notes: NOTES, notesSourceId: null, embedQuery: async () => [0] });
    expect(result.routes).toEqual([]);
    expect(result.chunks.map((c) => c.id)).toEqual(["only"]);
  });
});
