// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  AUTHORING_SYSTEM_PROMPT,
  buildUserMessage,
  chunkHeading,
  citationKey,
  citationMap,
} from "@/lib/authoring/prompt";
import { SYSTEM_PROMPT as PRAYER_PROMPT } from "@/lib/prayer/generate";
import type { RetrievedChunk } from "@/lib/retrieval/types";
import { chunk } from "@/tests/fakes/fakeRetrieval";

const retrieved = (overrides = {}): RetrievedChunk => ({
  ...chunk(overrides),
  score: 0.5,
  matchedBy: "both",
  ranks: { vector: 1, text: 1 },
});

describe("AUTHORING_SYSTEM_PROMPT (content/voice/authoring-prompt.md)", () => {
  it("is the file minus its HTML comments", () => {
    expect(AUTHORING_SYSTEM_PROMPT).not.toContain("<!--");
    expect(AUTHORING_SYSTEM_PROMPT.startsWith("You write answers")).toBe(true);
  });

  it("states the rule the whole pipeline exists for", () => {
    expect(AUTHORING_SYSTEM_PROMPT).toMatch(/must come from the passages/i);
    expect(AUTHORING_SYSTEM_PROMPT).toMatch(/If the passages do not answer the question, say so/i);
    expect(AUTHORING_SYSTEM_PROMPT).toMatch(/not drawing on what you already know/i);
  });

  it("holds DeepSeek's register down: length, prose, no lists, no hedging", () => {
    expect(AUTHORING_SYSTEM_PROMPT).toMatch(/300 to 600 words/);
    expect(AUTHORING_SYSTEM_PROMPT).toMatch(/No headings, no bullet points, no numbered lists/);
    expect(AUTHORING_SYSTEM_PROMPT).toMatch(/No hedging boilerplate/);
    expect(AUTHORING_SYSTEM_PROMPT).toMatch(/No throat-clearing/);
  });

  it("declines medical, legal and financial questions rather than advising", () => {
    expect(AUTHORING_SYSTEM_PROMPT).toMatch(/Do not give medical, legal or financial advice/);
    expect(AUTHORING_SYSTEM_PROMPT).toMatch(/question for their doctor/);
  });

  it("asks for authors by name rather than talk of \"the passages\"", () => {
    expect(AUTHORING_SYSTEM_PROMPT).toMatch(/Speak of the authors, not of "the passages"/);
  });

  it("carries three worked examples, one of them a decline", () => {
    expect(AUTHORING_SYSTEM_PROMPT.match(/^### Example /gm)).toHaveLength(3);
    expect(AUTHORING_SYSTEM_PROMPT.match(/<verdict>answered<\/verdict>/g)).toHaveLength(3);
    expect(AUTHORING_SYSTEM_PROMPT.match(/<verdict>not-in-sources<\/verdict>/g)).toHaveLength(2);
  });

  it("says how in-copyright books may be pointed at, without inventing where", () => {
    expect(AUTHORING_SYSTEM_PROMPT).toMatch(/Do not quote them, do not paraphrase a specific passage/);
    expect(AUTHORING_SYSTEM_PROMPT).toMatch(/never give a chapter, section or page number/);
    expect(AUTHORING_SYSTEM_PROMPT).not.toMatch(/in chapter \d/);
  });

  it("is not the prayer prompt: that one asks for a prayer as JSON", () => {
    expect(AUTHORING_SYSTEM_PROMPT).not.toBe(PRAYER_PROMPT);
    expect(AUTHORING_SYSTEM_PROMPT).not.toMatch(/return only a JSON object/i);
  });
});

describe("buildUserMessage", () => {
  const chunks = [retrieved({ sourceTitle: "World English Bible", sourceAuthor: null, ref: "Psalm 73:1-3", text: "Truly God is good." }), retrieved()];
  const message = buildUserMessage({
    question: "Is it okay to doubt God?",
    chunks,
    pointers: [{ slug: "keller-reason-for-god", title: "The Reason for God", author: "Timothy Keller", year: 2008 }],
  });

  it("puts the variable content in cost order: pointers, passages, question last", () => {
    expect(message.indexOf("The Reason for God")).toBeLessThan(message.indexOf("[S1]"));
    expect(message.indexOf("[S1]")).toBeLessThan(message.indexOf("<question>"));
    expect(message.trimEnd().endsWith("</question>")).toBe(true);
  });

  it("labels each passage with the heading its citation will be built from", () => {
    expect(message).toContain("[S1] World English Bible — Psalm 73:1-3\nTruly God is good.");
    expect(message).toContain("[S2] The Practice of the Presence of God — Brother Lawrence — Letter 4");
  });

  it("says plainly when nothing was retrieved", () => {
    const empty = buildUserMessage({ question: "What about crypto?", chunks: [] });
    expect(empty).toContain("No passages were retrieved");
    expect(empty).toContain("<question>");
  });
});

describe("citationMap", () => {
  it("numbers from one, in retrieval order", () => {
    const chunks = [retrieved({ id: "a" }), retrieved({ id: "b" })];
    expect(citationKey(0)).toBe("S1");
    expect(citationMap(chunks).get("S2")?.id).toBe("b");
  });
});

describe("chunkHeading", () => {
  it("leaves out what a source does not have", () => {
    expect(chunkHeading(retrieved({ sourceTitle: "World English Bible", sourceAuthor: null, ref: "Psalm 23" }))).toBe(
      "World English Bible — Psalm 23",
    );
  });
});
