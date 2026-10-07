// @vitest-environment node
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { NOTES_SOURCE_SLUG, type Note } from "@/lib/content/notes";
import { QuestionError, getQuestions, parseQuestion } from "@/lib/content/questions";

const restNote: Note = {
  slug: "rest-for-the-weary",
  title: "Rest for the weary",
  kind: "sermon",
  keywords: [],
  collection: null,
  ministry: null,
  preacher: null,
  date: null,
  scripture: [],
  summary: null,
  body: "",
  download: { path: null, filename: "rest-for-the-weary.txt", contentType: "text/plain" },
};

const context = {
  notes: [restNote],
  urls: new Map([["brother-lawrence-practice", "https://www.gutenberg.org/ebooks/13871"]]),
};

const FILE = `---
title: "How do I rest when I'm worn out?"
question: "How do I rest when I am worn out?"
topics:
  - rest
citations:
  - key: S2
    source: web-bible
    title: "World English Bible"
    ref: "Matthew 11:28-30"
    licence: public-domain
    text: "Come to me, all you who labor and are heavily burdened, and I will give you rest."
  - key: S4
    source: ${NOTES_SOURCE_SLUG}
    title: "Faith Experience sermon notes"
    author: "Faith Experience"
    ref: "Rest for the weary, Key truths"
    chapter: "Rest for the weary"
    section: "Key truths"
    licence: own
  - key: S5
    source: brother-lawrence-practice
    title: "The Practice of the Presence of God"
    author: "Brother Lawrence"
    ref: "Letter 4"
    licence: public-domain
  - key: S7
    source: web-bible
    title: "World English Bible"
    ref: "Psalm 4:8"
    licence: public-domain
reviewed: true
draftedAt: 2026-10-01T10:00:00.000Z
---

> **Unreviewed draft.** Left behind by mistake.

Rest is an invitation before it is a technique [S4]. Jesus says come [S2].

Brother Lawrence kept returning [S5]. The notes say it again [S4].

## Sources

- [S2] World English Bible — Matthew 11:28-30

## Further reading

- Paul E. Miller writes about this in A Praying Life (2009).
`;

describe("parseQuestion", () => {
  const q = parseQuestion("how-do-i-rest.mdx", FILE, context);

  it("numbers citations by first use and drops the ones edited out of the prose", () => {
    expect(q.citations.map((c) => [c.key, c.number])).toEqual([
      ["S4", 1],
      ["S2", 2],
      ["S5", 3],
    ]);
  });

  it("links a sermon-note citation to its note and the heading it came from", () => {
    expect(q.citations[0].note).toEqual({
      slug: "rest-for-the-weary",
      title: "Rest for the weary",
      kind: "sermon",
      href: "/notes/rest-for-the-weary#key-truths",
    });
    expect(q.citations[0].url).toBeNull();
  });

  it("carries scripture's verses and a book's public edition", () => {
    expect(q.citations[1].text).toContain("I will give you rest");
    expect(q.citations[2].url).toBe("https://www.gutenberg.org/ebooks/13871");
  });

  it("never shows an authoring banner as part of the answer", () => {
    expect(q.answer).toHaveLength(2);
    expect(q.answer.join(" ")).not.toContain("Unreviewed draft");
    expect(q.excerpt).toBe("Rest is an invitation before it is a technique. Jesus says come.");
  });

  it("reads the rest of the frontmatter and the further reading", () => {
    expect(q).toMatchObject({
      slug: "how-do-i-rest",
      title: "How do I rest when I'm worn out?",
      question: "How do I rest when I am worn out?",
      topics: ["rest"],
      reviewed: true,
      draftedAt: "2026-10-01T10:00:00.000Z",
      furtherReading: ["Paul E. Miller writes about this in A Praying Life (2009)."],
    });
  });

  it("refuses an answer that cites a label nothing resolves", () => {
    expect(() => parseQuestion("q.mdx", FILE.replace("Jesus says come [S2]", "Jesus says come [S9]"), context)).toThrow(
      QuestionError,
    );
  });

  it("refuses a citation to a sermon note that is no longer published", () => {
    expect(() => parseQuestion("q.mdx", FILE, { ...context, notes: [] })).toThrow(/not in content\/notes/);
  });

  it("reads drafts from before citations were in frontmatter, from their Sources block", () => {
    const legacy = `---
title: Old
reviewed: true
---

One claim [S1]. Another [S3].

## Sources

- [S1] Morning and Evening — Charles Spurgeon — Evening, November 9
- [S3] The Imitation of Christ — Thomas à Kempis — Chapter XVIII
`;
    const old = parseQuestion("old.mdx", legacy, context);
    expect(old.citations.map((c) => [c.number, c.label])).toEqual([
      [1, "Morning and Evening — Charles Spurgeon — Evening, November 9"],
      [2, "The Imitation of Christ — Thomas à Kempis — Chapter XVIII"],
    ]);
  });
});

describe("the published questions", () => {
  it("all load, with every label resolved", () => {
    const files = fs.readdirSync("content/questions").filter((f) => f.endsWith(".mdx"));
    expect(getQuestions({ includeDrafts: true })).toHaveLength(files.length);
  });
});
