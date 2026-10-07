// @vitest-environment node
import { describe, expect, it } from "vitest";
import { matchKeywords } from "@/lib/retrieval/keywords";

describe("matchKeywords", () => {
  const manual = ["islam*", "muslim*", "mecca", "quran*", "five pillars", "prophet of islam"];

  it("matches whole words, endings after a *, and phrases", () => {
    expect(matchKeywords("Why do Muslims face Mecca when they pray?", manual)).toEqual(["muslim*", "mecca"]);
    expect(matchKeywords("What are the five  pillars?", manual)).toEqual(["five pillars"]);
    expect(matchKeywords("Is Islamic teaching on Jesus the same?", manual)).toEqual(["islam*"]);
  });

  it("ignores apostrophes and case, so Qur’an, Qur'an and quran are one word", () => {
    expect(matchKeywords("What does the Qur’an say about Jesus?", manual)).toEqual(["quran*"]);
    expect(matchKeywords("QUR'ANIC verses", manual)).toEqual(["quran*"]);
  });

  it("does not match inside another word", () => {
    expect(matchKeywords("He was a muslin merchant from Meccano", manual)).toEqual([]);
  });
});
