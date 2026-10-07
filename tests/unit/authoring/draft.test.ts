// @vitest-environment node
import { describe, expect, it } from "vitest";
import matter from "gray-matter";
import {
  DraftParseError,
  MAX_WORDS,
  checkCitations,
  parseDraft,
  renderMdx,
  reviewDraft,
  slugFor,
  tidyAnswer,
  ungroundedLocations,
} from "@/lib/authoring/draft";
import { citationMap } from "@/lib/authoring/prompt";
import type { RetrievedChunk } from "@/lib/retrieval/types";
import { chunk } from "@/tests/fakes/fakeRetrieval";

const retrieved = (overrides = {}): RetrievedChunk => ({
  ...chunk(overrides),
  score: 0.5,
  matchedBy: "both",
  ranks: { vector: 1, text: 1 },
});

const REPLY = `<verdict>answered</verdict>
<title>Is it okay to doubt God?</title>
<topics>Doubt, Faith, honesty</topics>
<answer>
The psalms do not treat doubt as a failure of nerve [S1]. The doubt is the prayer [S2].
</answer>
<further-reading>
- Timothy Keller works through this in The Reason for God (2008).
</further-reading>`;

describe("parseDraft", () => {
  it("reads the tags the prompt asks for", () => {
    const draft = parseDraft(REPLY);
    expect(draft.verdict).toBe("answered");
    expect(draft.title).toBe("Is it okay to doubt God?");
    expect(draft.topics).toEqual(["doubt", "faith", "honesty"]);
    expect(draft.answer).toContain("[S1]");
    expect(draft.furtherReading).toEqual(["Timothy Keller works through this in The Reason for God (2008)."]);
  });

  it("reads a decline", () => {
    const draft = parseDraft(
      "<verdict>not-in-sources</verdict><title>Cryptocurrency</title><topics>money</topics><answer>Nothing here speaks to this.</answer><further-reading></further-reading>",
    );
    expect(draft.verdict).toBe("not-in-sources");
    expect(draft.furtherReading).toEqual([]);
  });

  it("throws, without echoing the reply, when the tags are missing", () => {
    expect(() => parseDraft("Sure! Here is a lovely answer about doubt.")).toThrow(DraftParseError);
    expect(() => parseDraft("<answer>text</answer>")).toThrow(/<title>/);
    expect(() => parseDraft("   ")).toThrow(/empty/);
  });

  it("strips the markdown a listier model reaches for", () => {
    expect(tidyAnswer("## Heading\n\n- **One** point\n- Another")).toBe("Heading\n\nOne point\nAnother");
  });
});

describe("checkCitations", () => {
  const citations = citationMap([retrieved(), retrieved()]);

  it("accepts labels that resolve to a retrieved passage", () => {
    const report = checkCitations(parseDraft(REPLY), citations);
    expect(report).toMatchObject({ used: ["S1", "S2"], unknown: [], valid: true });
  });

  it("rejects a label that matches nothing retrieved", () => {
    const draft = parseDraft(REPLY.replace("[S2]", "[S7]"));
    const report = checkCitations(draft, citations);
    expect(report.valid).toBe(false);
    expect(report.unknown).toEqual(["S7"]);
    expect(report.reason).toContain("S7");
  });

  it("rejects an answer that cites nothing at all", () => {
    const draft = parseDraft(REPLY.replace(/\[S\d\]/g, ""));
    expect(checkCitations(draft, citations)).toMatchObject({ valid: false, reason: expect.stringContaining("cites nothing") });
  });

  it("lets a decline cite nothing", () => {
    const draft = parseDraft(
      "<verdict>not-in-sources</verdict><title>x</title><topics>y</topics><answer>Nothing in the library speaks to this.</answer>",
    );
    expect(checkCitations(draft, citations).valid).toBe(true);
  });
});

describe("reviewDraft", () => {
  it("records only the sources actually cited", () => {
    const chunks = [
      retrieved({ sourceSlug: "web-bible" }),
      retrieved({ sourceSlug: "augustine-confessions" }),
      retrieved({ sourceSlug: "spurgeon-morning-and-evening" }),
    ];
    const result = reviewDraft(parseDraft(REPLY), chunks, citationMap(chunks));
    expect(result.sources).toEqual(["augustine-confessions", "web-bible"]);
    expect(result.valid).toBe(true);
  });

  it("is invalid when the answer quotes a source that may not be quoted", () => {
    const text = "He was more united to God in his ordinary occupations than when he left them for devotion.";
    const chunks = [retrieved({ licence: "reference-only", text })];
    const draft = parseDraft(REPLY.replace("The doubt is the prayer [S2].", `As the book has it: "${text}" [S1]`));
    const result = reviewDraft(draft, chunks, citationMap(chunks));
    expect(result.valid).toBe(false);
    expect(result.licence.map((v) => v.kind)).toContain("not-quotable");
  });
});

describe("ungrounded locations in further reading", () => {
  it("makes a draft invalid when it gives a chapter for a book it had no text from", () => {
    const withChapter = REPLY.replace(
      "- Timothy Keller works through this in The Reason for God (2008).",
      "- Timothy Keller works through this in chapter 2 of The Reason for God.",
    );
    const chunks = [retrieved(), retrieved()];
    const result = reviewDraft(parseDraft(withChapter), chunks, citationMap(chunks));
    expect(result.locations).toHaveLength(1);
    expect(result.valid).toBe(false);
    const clean = reviewDraft(parseDraft(REPLY), chunks, citationMap(chunks));
    expect(clean.locations).toEqual([]);
  });

  it("catches the usual spellings, and leaves years alone", () => {
    const lines = ["see ch. 3 of X", "pages 40-45 of Y", "section IV of Z", "The Reason for God (2008)"];
    const draft = { ...parseDraft(REPLY), furtherReading: lines };
    expect(ungroundedLocations(draft)).toEqual(lines.slice(0, 3));
  });
});

describe("slugFor", () => {
  it("makes a filename out of a question", () => {
    expect(slugFor("Is it okay to doubt God?")).toBe("is-it-okay-to-doubt-god");
    expect(slugFor("What about my friend's unbelief?")).toBe("what-about-my-friends-unbelief");
  });

  it("cuts at a word boundary", () => {
    const slug = slugFor("Why does God allow suffering in the world if he is good and powerful?", 30);
    expect(slug.length).toBeLessThanOrEqual(30);
    expect(slug.endsWith("-")).toBe(false);
  });
});

describe("renderMdx", () => {
  const chunks = [retrieved({ sourceSlug: "web-bible", sourceTitle: "World English Bible", sourceAuthor: null, ref: "Psalm 73:1-3" }), retrieved()];
  const citations = citationMap(chunks);
  const mdx = renderMdx({
    question: "Is it okay to doubt God?",
    result: reviewDraft(parseDraft(REPLY), chunks, citations),
    citations,
    provider: "deepseek",
    model: "deepseek-v4-pro",
    draftedAt: new Date("2026-09-17T20:00:00.000Z"),
  });

  it("writes frontmatter that the build gate and the site can read", () => {
    const { data } = matter(mdx);
    expect(data).toMatchObject({
      title: "Is it okay to doubt God?",
      question: "Is it okay to doubt God?",
      topics: ["doubt", "faith", "honesty"],
      sources: ["brother-lawrence-practice", "web-bible"],
      provider: "deepseek",
      model: "deepseek-v4-pro",
      reviewed: false,
    });
    expect(String(data.draftedAt instanceof Date ? data.draftedAt.toISOString() : data.draftedAt)).toContain("2026-09-17");
  });

  it("carries a visible banner and the citations, but no passage text", () => {
    expect(mdx).toContain("**Unreviewed draft.**");
    expect(mdx).toContain("- [S1] World English Bible — Psalm 73:1-3");
    expect(mdx).toContain("## Further reading");
    // The passages stay in the terminal: this file is one line away from publication.
    expect(mdx).not.toContain(chunks[1].text);
  });

  it("records each cited passage in frontmatter, with verses for scripture only", () => {
    const scripture = retrieved({
      sourceSlug: "web-bible",
      sourceTitle: "World English Bible",
      sourceAuthor: null,
      chapter: "Psalm 73",
      ref: "Psalm 73:1-3",
      book: "Psalms",
      chapterNum: 73,
      verseStart: 1,
      verseEnd: 3,
      text: "Surely God is good to Israel,\nto those who are pure in heart.",
    });
    const prose = retrieved();
    const cited = citationMap([scripture, prose]);
    const { data } = matter(
      renderMdx({
        question: "q",
        result: reviewDraft(parseDraft(REPLY), [scripture, prose], cited),
        citations: cited,
        provider: "deepseek",
        model: "m",
        draftedAt: new Date(),
      }),
    );
    expect(data.citations).toEqual([
      {
        key: "S1",
        source: "web-bible",
        title: "World English Bible",
        ref: "Psalm 73:1-3",
        chapter: "Psalm 73",
        licence: "public-domain",
        text: "Surely God is good to Israel, to those who are pure in heart.",
      },
      {
        key: "S2",
        source: "brother-lawrence-practice",
        title: "The Practice of the Presence of God",
        author: "Brother Lawrence",
        ref: "Letter 4",
        chapter: "Letter 4",
        licence: "public-domain",
      },
    ]);
  });

  it("puts a problem on the page when the draft has one", () => {
    const broken = parseDraft(REPLY.replace("[S2]", "[S9]"));
    const out = renderMdx({
      question: "q",
      result: reviewDraft(broken, chunks, citations),
      citations,
      provider: "deepseek",
      model: "m",
      draftedAt: new Date(),
    });
    expect(out).toContain("**Citation problem:**");
    expect(out).toContain("S9");
  });

  it("flags a draft that is outside the length the voice guide asks for", () => {
    expect(mdx).toContain(`the voice guide asks for 300–${MAX_WORDS}`);
  });
});
