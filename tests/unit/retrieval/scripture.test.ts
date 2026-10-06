// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { TtlCache } from "@/lib/retrieval/cache";
import {
  excerpt,
  formatPassages,
  groundedReferences,
  referenceIsGrounded,
  resetScriptureCache,
  searchScripture,
  versesOf,
} from "@/lib/retrieval/scripture";
import type { ScripturePassage } from "@/lib/retrieval/types";
import { fakeRpc, scriptureRow } from "@/tests/fakes/fakeRetrieval";

const SITUATION =
  "My sister Orla was diagnosed on Tuesday and I cannot sleep. I keep reading Philippians 4:6-7.";

beforeEach(() => resetScriptureCache());

describe("searchScripture", () => {
  it("looks up the references typed, first, as structured references", async () => {
    const client = fakeRpc({ search_scripture: [scriptureRow()] });
    const passages = await searchScripture(SITUATION, { client, cache: null });
    const refs = client.calls[0].args.refs as { book: string }[];
    expect(refs[0]).toEqual({ book: "Philippians", chapter: 4, verseStart: 6, verseEnd: 7 });
    expect(passages[0]).toMatchObject({ ref: "Philippians 4:6-7", matchedBy: "reference" });
  });

  it("sends references only: no search terms and no words from the message", async () => {
    const client = fakeRpc({ search_scripture: [] });
    await searchScripture(SITUATION, { client, cache: null });
    const args = client.calls[0].args;
    expect(args.terms).toBeNull();
    const sent = JSON.stringify(args).toLowerCase();
    for (const word of ["orla", "sister", "diagnosed", "tuesday", "sleep"]) expect(sent).not.toContain(word);
  });

  it("offers the passages for the situation the words describe", async () => {
    const client = fakeRpc({ search_scripture: [] });
    await searchScripture("my mother died last spring and grief comes in waves", { client, cache: null });
    const refs = (client.calls[0].args.refs as { book: string; chapter: number; verseStart: number }[]).map(
      (r) => `${r.book} ${r.chapter}:${r.verseStart}`,
    );
    expect(refs).toContain("Psalms 34:18");
    expect(refs).toContain("Matthew 5:4");
    expect(refs.join(" ")).not.toMatch(/Chronicles|Exodus/);
  });

  it("offers only the safety passages when the route has detected a crisis", async () => {
    const client = fakeRpc({ search_scripture: [] });
    await searchScripture("my husband gets angry and I want to forgive him", { client, cache: null, crisis: true });
    const books = (client.calls[0].args.refs as { book: string }[]).map((r) => r.book);
    expect(books).not.toContain("Colossians"); // "forgiving each other" is not for someone being hurt
    expect(books).toContain("Psalms");
  });

  it("offers the gentle default set when nothing is recognised", async () => {
    const client = fakeRpc({ search_scripture: [] });
    await searchScripture("hello", { client, cache: null });
    const first = (client.calls[0].args.refs as { book: string; chapter: number }[])[0];
    expect(first).toMatchObject({ book: "Psalms", chapter: 46 });
  });

  it("returns at most the limit, and at most ten", async () => {
    const rows = Array.from({ length: 10 }, (_, i) =>
      scriptureRow({ id: `v${i}`, ref: `Psalm ${i + 1}:1`, book: "Psalms", chapter_num: i + 1, verse_start: 1, verse_end: 1, text: `1 Verse ${i}.` }),
    );
    const client = fakeRpc({ search_scripture: rows });
    const passages = await searchScripture("Psalm 1:1 Psalm 2:1 Psalm 3:1 Psalm 4:1 Psalm 5:1", { client, cache: null, limit: 99 });
    expect(client.calls[0].args.match_count).toBe(10);
    expect(passages.length).toBeLessThanOrEqual(10);
  });

  it("answers a second message about the same thing from memory", async () => {
    const client = fakeRpc({ search_scripture: [scriptureRow()] });
    const cache = new TtlCache<ScripturePassage[]>(10, 1000);
    const first = await searchScripture("I cannot sleep for worry", { client, cache, now: () => 0 });
    const second = await searchScripture("so anxious, and I cannot sleep", { client, cache, now: () => 500 });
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

  it("raises a database failure to the caller", async () => {
    const client = fakeRpc({ search_scripture: { error: "permission denied" } });
    await expect(searchScripture("anxious", { client, cache: null })).rejects.toThrow(/permission denied/);
  });
});

describe("excerpt and versesOf", () => {
  const chunk = (verseStart: number, verseEnd: number, text: string): ScripturePassage => ({
    id: `c${verseStart}`,
    sourceSlug: "web-bible",
    sourceTitle: "World English Bible",
    ref: `Philippians 4:${verseStart}-${verseEnd}`,
    book: "Philippians",
    chapter: 4,
    verseStart,
    verseEnd,
    text,
    matchedBy: "reference",
  });

  it("splits a chunk into its verses, trusting only the expected numbers", () => {
    const verses = versesOf(chunk(5, 7, "5 Let your gentleness be known. 6 He fed 12 baskets full. 7 And the peace of God."));
    expect([...verses.keys()]).toEqual([5, 6, 7]);
    expect(verses.get(6)).toBe("He fed 12 baskets full.");
  });

  it("offers exactly the verse asked for, without its neighbours", () => {
    const [passage] = excerpt({ book: "Philippians", chapter: 4, verseStart: 6, verseEnd: 6 }, [
      chunk(1, 6, "1 Therefore, my brothers. 2 a 3 b 4 c 5 d 6 In nothing be anxious."),
      chunk(7, 10, "7 And the peace of God. 8 Finally. 9 The things. 10 But I rejoice."),
    ]);
    expect(passage).toMatchObject({ ref: "Philippians 4:6", verseStart: 6, verseEnd: 6, text: "In nothing be anxious." });
  });

  it("puts a range back together across a chunk boundary", () => {
    const [passage] = excerpt({ book: "Philippians", chapter: 4, verseStart: 6, verseEnd: 7 }, [
      chunk(1, 6, "1 a 2 b 3 c 4 d 5 e 6 In nothing be anxious."),
      chunk(7, 10, "7 And the peace of God. 8 f 9 g 10 h"),
    ]);
    expect(passage).toMatchObject({
      ref: "Philippians 4:6-7",
      text: "6 In nothing be anxious. 7 And the peace of God.",
    });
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

  it("rejects a wider citation than it was shown, or the whole chapter", () => {
    expect(referenceIsGrounded("Philippians 4:6-9", passages)).toBe(false);
    expect(referenceIsGrounded("Philippians 4", passages)).toBe(false);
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
