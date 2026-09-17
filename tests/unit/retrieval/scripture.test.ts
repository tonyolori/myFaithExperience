// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { TtlCache } from "@/lib/retrieval/cache";
import {
  formatPassages,
  groundedReferences,
  referenceIsGrounded,
  resetScriptureCache,
  searchScripture,
} from "@/lib/retrieval/scripture";
import type { ScripturePassage } from "@/lib/retrieval/types";
import { fakeRpc, scriptureRow } from "@/tests/fakes/fakeRetrieval";

const SITUATION =
  "My sister Orla was diagnosed on Tuesday and I cannot sleep. I keep reading Philippians 4:6-7.";

beforeEach(() => resetScriptureCache());

describe("searchScripture", () => {
  it("passes explicit references through as structured references", async () => {
    const client = fakeRpc({ search_scripture: [scriptureRow()] });
    const passages = await searchScripture(SITUATION, { client, cache: null });
    expect(client.calls[0].args.refs).toEqual([
      { book: "Philippians", chapter: 4, verseStart: 6, verseEnd: 7 },
    ]);
    expect(passages[0]).toMatchObject({ ref: "Philippians 4:6-7", matchedBy: "reference" });
  });

  it("sends search terms, never the message", async () => {
    const client = fakeRpc({ search_scripture: [] });
    await searchScripture(SITUATION, { client, cache: null });
    const terms = String(client.calls[0].args.terms);
    expect(terms).not.toContain(SITUATION);
    expect(terms).not.toContain("cannot");
    expect(terms).toContain("sister");
    expect(terms).toContain(" or ");
    // Capped: a long message cannot be reconstructed from the query.
    const long = await (async () => {
      const wordy = fakeRpc({ search_scripture: [] });
      await searchScripture(Array.from({ length: 200 }, (_, i) => `word${i}`).join(" "), {
        client: wordy,
        cache: null,
      });
      return String(wordy.calls[0].args.terms);
    })();
    expect(long.split(" or ")).toHaveLength(12);
  });

  it("clamps how many passages it will ask for", async () => {
    const client = fakeRpc({ search_scripture: [] });
    await searchScripture("anxious", { client, cache: null, limit: 99 });
    expect(client.calls[0].args.match_count).toBe(10);
  });

  it("answers the second identical question from memory", async () => {
    const client = fakeRpc({ search_scripture: [scriptureRow()] });
    const cache = new TtlCache<ScripturePassage[]>(10, 1000);
    const first = await searchScripture("I cannot sleep for worry", { client, cache, now: () => 0 });
    const second = await searchScripture("worry, and I cannot sleep", { client, cache, now: () => 500 });
    expect(client.calls).toHaveLength(1);
    expect(second).toEqual(first);
  });

  it("asks again once the entry has expired", async () => {
    const client = fakeRpc({ search_scripture: [scriptureRow()] });
    const cache = new TtlCache<ScripturePassage[]>(10, 1000);
    await searchScripture("I cannot sleep for worry", { client, cache, now: () => 0 });
    await searchScripture("I cannot sleep for worry", { client, cache, now: () => 2000 });
    expect(client.calls).toHaveLength(2);
  });

  it("is empty, not an error, when Supabase is not configured", async () => {
    expect(await searchScripture(SITUATION, { client: null })).toEqual([]);
  });

  it("is empty when there is nothing to search for", async () => {
    const client = fakeRpc({ search_scripture: [scriptureRow()] });
    expect(await searchScripture("the and of it", { client, cache: null })).toEqual([]);
    expect(client.calls).toHaveLength(0);
  });

  it("raises a database failure to the caller", async () => {
    const client = fakeRpc({ search_scripture: { error: "permission denied" } });
    await expect(searchScripture("anxious", { client, cache: null })).rejects.toThrow(/permission denied/);
  });
});

describe("referenceIsGrounded", () => {
  const passages: ScripturePassage[] = [
    {
      id: "p1",
      sourceSlug: "web-bible",
      sourceTitle: "World English Bible",
      ref: "Philippians 4:6-7",
      book: "Philippians",
      chapter: 4,
      verseStart: 6,
      verseEnd: 7,
      text: "In nothing be anxious.",
      matchedBy: "reference",
    },
  ];

  it("accepts the passage itself and a narrower citation of it", () => {
    expect(referenceIsGrounded("Philippians 4:6-7", passages)).toBe(true);
    expect(referenceIsGrounded("Philippians 4:7", passages)).toBe(true);
    expect(referenceIsGrounded("Phil 4:6", passages)).toBe(true);
  });

  it("rejects a neighbouring verse, another chapter, another book and a book that does not exist", () => {
    expect(referenceIsGrounded("Philippians 4:8", passages)).toBe(false);
    expect(referenceIsGrounded("Philippians 3:6", passages)).toBe(false);
    expect(referenceIsGrounded("Colossians 4:6", passages)).toBe(false);
    expect(referenceIsGrounded("Hezekiah 3:16", passages)).toBe(false);
  });

  it("keeps only the grounded references", () => {
    expect(groundedReferences(["Philippians 4:7", "Psalm 23:1"], passages)).toEqual(["Philippians 4:7"]);
    expect(groundedReferences(["Psalm 23:1"], [])).toEqual([]);
  });
});

describe("formatPassages", () => {
  it("writes one reference and its text per passage", () => {
    expect(
      formatPassages([
        {
          id: "p1",
          sourceSlug: "web-bible",
          sourceTitle: "World English Bible",
          ref: "Psalm 34:18",
          book: "Psalms",
          chapter: 34,
          verseStart: 18,
          verseEnd: 18,
          text: "Yahweh is near to those who have a broken heart.",
          matchedBy: "search",
        },
      ]),
    ).toBe("Psalm 34:18 — Yahweh is near to those who have a broken heart.");
  });
});
