// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  CANONICAL_BOOKS,
  formatRef,
  normaliseBook,
  parseReferences,
} from "@/lib/retrieval/references";

describe("normaliseBook", () => {
  it("accepts the spellings people type", () => {
    expect(normaliseBook("Phil")).toBe("Philippians");
    expect(normaliseBook("phil.")).toBe("Philippians");
    expect(normaliseBook("1 cor")).toBe("1 Corinthians");
    expect(normaliseBook("1Cor")).toBe("1 Corinthians");
    expect(normaliseBook("I Corinthians")).toBe("1 Corinthians");
    expect(normaliseBook("Second Timothy")).toBe("2 Timothy");
    expect(normaliseBook("Song")).toBe("Song of Solomon");
    expect(normaliseBook("Psalm")).toBe("Psalms");
  });

  it("is null for anything that is not a book", () => {
    expect(normaliseBook("Hopefulness")).toBeNull();
    expect(normaliseBook("")).toBeNull();
  });

  it("covers the 66-book canon", () => {
    expect(CANONICAL_BOOKS).toHaveLength(66);
  });
});

describe("book codes", () => {
  it("are read from files but never from what somebody typed", () => {
    // "Mar 5" in a message is the fifth of March, not Mark 5.
    expect(parseReferences("I have felt this way since Mar 5")).toEqual([]);
    expect(parseReferences("PHI 4:6")).toEqual([]);
  });
});

describe("parseReferences", () => {
  it("finds a reference with a verse range, including an en dash", () => {
    expect(parseReferences("I keep coming back to Philippians 4:6–7 at night")).toEqual([
      { book: "Philippians", chapter: 4, verseStart: 6, verseEnd: 7 },
    ]);
  });

  it("finds several, de-duplicates and keeps order", () => {
    const refs = parseReferences("1 Cor 13:4-7, then 2 Timothy 1:7, then 1 Cor 13:4-7 again");
    expect(refs.map(formatRef)).toEqual(["1 Corinthians 13:4-7", "2 Timothy 1:7"]);
  });

  it("reads a chapter-only reference as the whole chapter", () => {
    expect(parseReferences("Psalm 23 got me through")).toEqual([
      { book: "Psalms", chapter: 23, verseStart: null, verseEnd: null },
    ]);
  });

  it("does not turn ordinary sentences into scripture", () => {
    // "is 400", "am 3": short abbreviations in lower case are prose.
    expect(parseReferences("the rent is 400 a month and I am 3 months behind")).toEqual([]);
    expect(parseReferences("no numbers here at all")).toEqual([]);
  });

  it("caps how many references one message can ask for", () => {
    const many = Array.from({ length: 12 }, (_, i) => `Psalm ${i + 1}:1`).join(" ");
    expect(parseReferences(many)).toHaveLength(5);
  });

  it("rejects an impossible chapter or a backwards range", () => {
    expect(parseReferences("Genesis 900:1")).toEqual([]);
    expect(parseReferences("John 3:16-2")).toEqual([]);
  });
});

describe("formatRef", () => {
  it("writes a single psalm as Psalm, the book as Psalms", () => {
    expect(formatRef({ book: "Psalms", chapter: 34, verseStart: 18, verseEnd: 18 })).toBe("Psalm 34:18");
    expect(formatRef({ book: "Psalms", chapter: 23, verseStart: null, verseEnd: null })).toBe("Psalms 23");
  });

  it("writes ranges and single verses", () => {
    expect(formatRef({ book: "Philippians", chapter: 4, verseStart: 6, verseEnd: 7 })).toBe("Philippians 4:6-7");
    expect(formatRef({ book: "John", chapter: 3, verseStart: 16, verseEnd: null })).toBe("John 3:16");
  });
});
