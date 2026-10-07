// @vitest-environment node
import { describe, expect, it } from "vitest";
import { type AskIndex, findMatches, terms } from "@/lib/content/match";

const MANUAL_KEYWORDS = ["islam*", "muslim*", "mecca", "quran*", "five times a day"];

const INDEX: AskIndex = {
  questions: [
    {
      slug: "did-jesus-die-on-the-cross",
      title: "Did Jesus really die on the cross?",
      question: "My friend says Jesus never died on the cross. What do I say?",
      excerpt: "The gospels are plain that he died, and the manual sets out why that matters.",
      topics: ["crucifixion"],
      keywords: MANUAL_KEYWORDS,
    },
    {
      slug: "can-someone-have-real-doubts",
      title: "Can someone have real doubts and still have faith?",
      question: "Can someone have real doubts and still have faith?",
      excerpt: "Yes, in the sense these readings assume.",
      topics: ["doubt", "faith"],
      keywords: [],
    },
  ],
  notes: [
    {
      slug: "finding-salaam-training-manual",
      title: "Finding Salaam training manual",
      label: "Training manual",
      href: "/learn/finding-salaam-training-manual",
      summary: "Understanding Islam and sharing the gospel with Muslims.",
      keywords: MANUAL_KEYWORDS,
    },
  ],
};

describe("terms", () => {
  it("keeps content words, stemmed, and drops the rest", () => {
    expect(terms("I keep doubting; are my doubts a sin?")).toEqual(["keep", "doubt", "sin"]);
  });
});

describe("findMatches", () => {
  it("finds the manual, and the answer built on it, from a keyword alone", () => {
    const found = findMatches("Why do they face Mecca?", INDEX);
    expect(found.notes.map((m) => m.item.slug)).toEqual(["finding-salaam-training-manual"]);
    expect(found.notes[0].keywords).toEqual(["mecca"]);
    expect(found.questions.map((m) => m.item.slug)).toEqual(["did-jesus-die-on-the-cross"]);
  });

  it("finds an answer by the words it shares with the question", () => {
    const found = findMatches("I have so many doubts, do I still have faith?", INDEX);
    expect(found.questions[0].item.slug).toBe("can-someone-have-real-doubts");
    expect(found.notes).toEqual([]);
  });

  it("offers nothing for a question nothing speaks to", () => {
    expect(findMatches("How should I budget my salary?", INDEX)).toEqual({ questions: [], notes: [] });
    expect(findMatches("   ", INDEX)).toEqual({ questions: [], notes: [] });
  });
});
