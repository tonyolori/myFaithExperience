// @vitest-environment node
import { describe, expect, it } from "vitest";
import { chaptersOf, locateSection } from "@/lib/content/chapters";
import { noteHref } from "@/lib/content/notes";

const MANUAL = [
  "## Introduction",
  "",
  "Finding Salaam is a ministry.",
  "",
  "## Purpose of this manual",
  "",
  "1. To help.",
  "",
  "## Chapter 1: The call",
  "",
  "We have received the Great Commission.",
  "",
  "### 1.1 Who are Muslims?",
  "",
  "People who practise Islam.",
  "",
  "## Chapter 6: Answering objections",
  "",
  "Objections come up.",
  "",
  "## His deity",
  "",
  "#### 6.1.1 A detail",
  "",
  "More.",
].join("\n");

describe("chaptersOf", () => {
  const chapters = chaptersOf(MANUAL);

  it("starts chapters at the manual's own Chapter headings, with what comes before as the introduction", () => {
    expect(chapters.map((c) => [c.number, c.slug, c.title])).toEqual([
      [1, "introduction", "Introduction"],
      [2, "chapter-1-the-call", "Chapter 1: The call"],
      [3, "chapter-6-answering-objections", "Chapter 6: Answering objections"],
    ]);
  });

  it("keeps other headings as sections of their chapter, with the anchors the page renders", () => {
    expect(chapters[0].sections).toEqual([{ title: "Purpose of this manual", id: "purpose-of-this-manual", level: 2 }]);
    expect(chapters[1].sections).toEqual([{ title: "1.1 Who are Muslims?", id: "1-1-who-are-muslims", level: 3 }]);
    expect(chapters[2].sections.map((s) => s.title)).toEqual(["His deity", "6.1.1 A detail"]);
    expect(chapters[1].body.startsWith("We have received")).toBe(true);
  });

  it("counts words and reading time", () => {
    expect(chapters[1].words).toBe(13);
    expect(chapters[1].minutes).toBe(1);
  });

  it("splits at every level-two heading when a manual has no Chapter headings", () => {
    const plain = chaptersOf("Opening words.\n\n## Prayer\n\nPray.\n\n## Fasting\n\nFast.");
    expect(plain.map((c) => c.title)).toEqual(["Introduction", "Prayer", "Fasting"]);
  });
});

describe("locateSection and noteHref", () => {
  const chapters = chaptersOf(MANUAL);
  const manual = { slug: "salaam", title: "Finding Salaam", kind: "manual" as const, body: MANUAL };

  it("finds the chapter a cited heading sits in", () => {
    expect(locateSection(chapters, "1.1 Who are Muslims?")).toEqual({ chapter: chapters[1], anchor: "1-1-who-are-muslims" });
    expect(locateSection(chapters, "Chapter 6: Answering objections")).toEqual({ chapter: chapters[2], anchor: null });
    expect(locateSection(chapters, "Nowhere")).toBeNull();
  });

  it("sends a manual citation to its chapter on /learn, and a sermon note's to /notes", () => {
    expect(noteHref(manual, "1.1 Who are Muslims?")).toBe("/learn/salaam/chapter-1-the-call#1-1-who-are-muslims");
    expect(noteHref(manual, "Finding Salaam")).toBe("/learn/salaam");
    expect(noteHref(manual)).toBe("/learn/salaam/introduction");
    const sermon = { slug: "rest", title: "Rest", kind: "sermon" as const, body: "" };
    expect(noteHref(sermon, "Key truths")).toBe("/notes/rest#key-truths");
    expect(noteHref(sermon, "Rest")).toBe("/notes/rest");
  });
});
