// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  DEFAULT_TARGET_TOKENS,
  chunkProse,
  chunkScripture,
  parseVerses,
  toBlocks,
} from "@/lib/retrieval/chunk";
import { estimateTokens } from "@/lib/retrieval/text";

const paragraph = (n: number, word = "grace") => `${Array.from({ length: n }, () => word).join(" ")}.`;

describe("toBlocks", () => {
  it("keeps the heading that was in force above each paragraph", () => {
    const blocks = toBlocks(`# Chapter One\n\nFirst paragraph.\n\n### On waiting\n\nSecond paragraph.`);
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toMatchObject({ chapter: "Chapter One", section: null, text: "First paragraph." });
    expect(blocks[1]).toMatchObject({ chapter: "Chapter One", section: "On waiting", text: "Second paragraph." });
  });

  it("never reads a scripture reference as a heading, and trusts real headings when a file has them", () => {
    // Spurgeon: the line under a reading is the verse it is about.
    const spurgeon = toBlocks("## Morning, March 3\n\nServe the Lord with gladness.\n\nPsalm 100:2\n\nDelight in divine service.");
    expect(new Set(spurgeon.map((b) => b.chapter))).toEqual(new Set(["Morning, March 3"]));
    const plain = toBlocks("Psalm 100:2\n\nDelight in divine service.");
    expect(plain[0].chapter).toBeNull();
  });

  it("reads the headings plain-text books use", () => {
    const blocks = toBlocks(`Letter 4\n\nI have given up all forms of devotion.\n\nConversation 2\n\nHe told me.`);
    expect(blocks.map((b) => b.chapter)).toEqual(["Letter 4", "Conversation 2"]);
  });
});

describe("chunkProse", () => {
  it("starts a new chunk at a chapter boundary even when there is room", () => {
    const text = `# One\n\n${paragraph(20)}\n\n# Two\n\n${paragraph(20)}`;
    const chunks = chunkProse(text);
    expect(chunks).toHaveLength(2);
    expect(chunks.map((c) => c.chapter)).toEqual(["One", "Two"]);
    expect(chunks[1].text).not.toContain("One");
  });

  it("fills to about the target and numbers chunks from zero", () => {
    const body = Array.from({ length: 12 }, (_, i) => paragraph(80, `word${i}`)).join("\n\n");
    const chunks = chunkProse(`# Long\n\n${body}`);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.map((c) => c.ordinal)).toEqual(chunks.map((_, i) => i));
    for (const chunk of chunks) {
      expect(chunk.tokenCount).toBeLessThanOrEqual(DEFAULT_TARGET_TOKENS * 1.25);
    }
  });

  // Real paragraphs: several sentences each, as books have them.
  const prose = (n: number, tag: string) =>
    Array.from({ length: n }, (_, i) => `The ${tag} sentence number ${i} says something plain and short.`).join(" ");

  it("overlaps consecutive chunks inside a chapter with whole closing sentences", () => {
    const body = Array.from({ length: 12 }, (_, i) => prose(8, `p${i}`)).join("\n\n");
    const chunks = chunkProse(`# Long\n\n${body}\n\n# Next\n\n${paragraph(20, "other")}`);
    const inChapter = chunks.filter((c) => c.chapter === "Long");
    expect(inChapter.length).toBeGreaterThan(1);
    const firstEnd = inChapter[0].text.split("\n\n").at(-1)!;
    const carried = inChapter[1].text.split("\n\n")[0];
    // The carried text is the tail of the previous chunk, begins at a
    // sentence, and stays inside the overlap budget.
    expect(firstEnd.endsWith(carried)).toBe(true);
    expect(carried.startsWith("The ")).toBe(true);
    expect(estimateTokens(carried)).toBeLessThanOrEqual(Math.round(DEFAULT_TARGET_TOKENS * 0.15));
    const next = chunks.find((c) => c.chapter === "Next");
    expect(next?.text).toBe(paragraph(20, "other"));
  });

  it("never lets overlap push a chunk past target plus the overlap budget", () => {
    const longSentence = `${"clause and ".repeat(60)}end.`;
    const body = Array.from({ length: 10 }, () => `${prose(3, "x")} ${longSentence}`).join("\n\n");
    const limit = DEFAULT_TARGET_TOKENS * 1.15 + 10;
    for (const chunk of chunkProse(`# One\n\n${body}`)) {
      expect(chunk.tokenCount).toBeLessThanOrEqual(limit);
    }
  });

  it("cuts a block with no sentence ends at word boundaries rather than overflowing", () => {
    const list = Array.from({ length: 900 }, (_, i) => `item${i}`).join(" ");
    const chunks = chunkProse(list);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) expect(chunk.tokenCount).toBeLessThanOrEqual(DEFAULT_TARGET_TOKENS * 1.25);
    expect(chunks.map((c) => c.text).join(" ")).toContain("item899");
  });

  it("splits an oversized paragraph at sentence ends, never mid-sentence", () => {
    const sentence = "He kept the presence of God through the noise of the kitchen.";
    const huge = Array.from({ length: 200 }, () => sentence).join(" ");
    const chunks = chunkProse(huge);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.text.trim().endsWith(".")).toBe(true);
      expect(chunk.text.trim().startsWith("He kept")).toBe(true);
      expect(estimateTokens(chunk.text)).toBeLessThanOrEqual(DEFAULT_TARGET_TOKENS * 1.25);
    }
  });

  it("carries no scripture metadata, and cites the heading path it opens under", () => {
    const [chunk] = chunkProse(`# One\n\n${paragraph(10)}`);
    expect(chunk.book).toBeNull();
    expect(chunk.verseStart).toBeNull();
    expect(chunk.ref).toBe("One");
    const [nested] = chunkProse(`# Book I\n\n### Chapter III\n\n${paragraph(10)}`);
    expect(nested.ref).toBe("Book I, Chapter III");
    const [bare] = chunkProse(paragraph(10));
    expect(bare.ref).toBeNull();
  });
});

describe("parseVerses", () => {
  it("reads verse-per-line text and carries the book down the file", () => {
    const { verses, skipped } = parseVerses(
      [
        "Philippians 4:6 In nothing be anxious, but in everything, by prayer and petition, let your requests be made known to God.",
        "4:7 And the peace of God, which surpasses all understanding, will guard your hearts.",
        "",
        "Psalms",
        "34:18 Yahweh is near to those who have a broken heart.",
        "-- a note from the editor --",
      ].join("\n"),
    );
    expect(verses).toHaveLength(3);
    expect(verses[1]).toMatchObject({ book: "Philippians", chapter: 4, verse: 7 });
    expect(verses[2]).toMatchObject({ book: "Psalms", chapter: 34, verse: 18 });
    expect(skipped).toBe(1);
  });

  it("files a line under the book it names or not at all, never under the previous book", () => {
    const { verses, skipped } = parseVerses(
      ["MAL 4:6 He will turn the hearts.", "TOB 1:1 The book of the words of Tobit.", "1:2 who in the days of Enemessar", "MAT 1:1 The book of the genealogy."].join("\n"),
    );
    expect(verses.map((v) => `${v.book} ${v.chapter}:${v.verse}`)).toEqual(["Malachi 4:6", "Matthew 1:1"]);
    expect(skipped).toBe(2);
  });

  it("reads the book codes Bible files use", () => {
    const { verses } = parseVerses("JOH 3:16 For God so loved the world.\nJHN 3:17 For God didn't send his Son.\nSOL 2:10 My beloved spoke.");
    expect(verses.map((v) => v.book)).toEqual(["John", "John", "Song of Solomon"]);
  });

  it("uses the manifest's book when the file never names one", () => {
    const { verses } = parseVerses("1:1 In the beginning was the Word.", "John");
    expect(verses[0]).toMatchObject({ book: "John", chapter: 1, verse: 1 });
  });
});

describe("chunkScripture", () => {
  const verses = Array.from({ length: 40 }, (_, i) => ({
    book: "Psalms",
    chapter: i < 20 ? 34 : 35,
    verse: (i % 20) + 1,
    text: `Verse ${(i % 20) + 1} ${"word ".repeat(12).trim()}.`,
  }));

  it("never splits a verse and never spans a chapter", () => {
    const chunks = chunkScripture(verses);
    for (const chunk of chunks) {
      expect(chunk.verseStart).not.toBeNull();
      expect(chunk.verseEnd! >= chunk.verseStart!).toBe(true);
      // Every verse in the chunk is whole: it opens with its number and ends in a stop.
      expect(chunk.text.startsWith(`${chunk.verseStart} `)).toBe(true);
      expect(chunk.text.trim().endsWith(".")).toBe(true);
    }
    const chapters = new Set(chunks.map((c) => `${c.book} ${c.chapterNum}`));
    expect([...chapters]).toEqual(["Psalms 34", "Psalms 35"]);
  });

  it("covers every verse exactly once, in order, with no overlap", () => {
    const chunks = chunkScripture(verses);
    const covered: string[] = [];
    for (const chunk of chunks) {
      for (let v = chunk.verseStart!; v <= chunk.verseEnd!; v++) covered.push(`${chunk.chapterNum}:${v}`);
    }
    expect(covered).toEqual(verses.map((v) => `${v.chapter}:${v.verse}`));
  });

  it("writes the citation the site uses", () => {
    const [chunk] = chunkScripture([
      { book: "Philippians", chapter: 4, verse: 6, text: "In nothing be anxious." },
      { book: "Philippians", chapter: 4, verse: 7, text: "And the peace of God." },
    ]);
    expect(chunk.ref).toBe("Philippians 4:6-7");
    expect(chunk.chapter).toBe("Philippians 4");
    expect(chunk.text).toBe("6 In nothing be anxious. 7 And the peace of God.");
  });
});
