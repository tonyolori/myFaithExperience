// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  estimateTokens,
  ftsQuery,
  normaliseQuery,
  normaliseWhitespace,
  searchTerms,
  sentences,
  sha256,
} from "@/lib/retrieval/text";

describe("searchTerms", () => {
  it("keeps the words that carry meaning and drops the rest", () => {
    expect(searchTerms("I can't sleep and I am so afraid of tomorrow")).toEqual([
      "sleep",
      "afraid",
      "tomorrow",
    ]);
  });

  it("de-duplicates, lower-cases and caps", () => {
    expect(searchTerms("Grief GRIEF grief anger", 2)).toEqual(["grief", "anger"]);
    expect(searchTerms(Array.from({ length: 50 }, (_, i) => `word${i}`).join(" "))).toHaveLength(12);
  });
});

describe("ftsQuery", () => {
  it("joins terms with or, because spaces would mean and", () => {
    expect(ftsQuery("anxious about money and work")).toBe("anxious or money or work");
  });
});

describe("normaliseQuery", () => {
  it("is order-independent, so two ways of saying it share a cache entry", () => {
    expect(normaliseQuery(["sleep", "afraid"])).toBe(normaliseQuery(["afraid", "sleep"]));
  });
});

describe("estimateTokens", () => {
  it("grows with the text and is zero for nothing", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens("one two three four")).toBeGreaterThan(0);
    expect(estimateTokens("word ".repeat(100))).toBeGreaterThan(estimateTokens("word ".repeat(10)));
  });
});

describe("sentences", () => {
  it("does not break at an abbreviation", () => {
    expect(sentences("St. Augustine wrote it. Then he stopped.")).toEqual([
      "St. Augustine wrote it.",
      "Then he stopped.",
    ]);
  });
});

describe("normaliseWhitespace", () => {
  it("squares up the whitespace ebooks arrive with", () => {
    expect(normaliseWhitespace("a  b\r\n\r\n\r\n\r\nc  d")).toBe("a b\n\nc d");
  });
});

describe("sha256", () => {
  it("is stable and hex", async () => {
    await expect(sha256("grace")).resolves.toMatch(/^[0-9a-f]{64}$/);
    expect(await sha256("grace")).toBe(await sha256("grace"));
    expect(await sha256("grace")).not.toBe(await sha256("Grace"));
  });
});
