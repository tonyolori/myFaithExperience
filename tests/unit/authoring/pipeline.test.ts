// @vitest-environment node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import matter from "gray-matter";
import { parseDraft, renderMdx, reviewDraft, slugFor } from "@/lib/authoring/draft";
import { AUTHORING_SYSTEM_PROMPT, buildUserMessage, citationMap } from "@/lib/authoring/prompt";
import { search } from "@/lib/retrieval/search";
import { chunkRow, fakeRpc } from "@/tests/fakes/fakeRetrieval";

/**
 * The authoring path end to end, with the database and the model faked: a
 * question goes in, and a file that the build refuses to publish comes out.
 *
 * The CLI on top of this is argument parsing and printing; everything that
 * decides what reaches the site is here.
 */

// Deliberately not one of the questions in the prompt's worked examples.
const QUESTION = "Can I keep believing while I am still unsure?";

const REPLY = `<verdict>answered</verdict>
<title>Believing while unsure</title>
<topics>doubt, faith</topics>
<answer>
The psalms do not treat doubt as a failure of nerve [S1]. Augustine spent years unable to hold what he had held [S2]. ${"The doubt is spoken rather than hidden, and that is the difference. ".repeat(30)}
</answer>
<further-reading>
- Timothy Keller works through the intellectual side of this in The Reason for God (2008).
</further-reading>`;

const temporary: string[] = [];
afterEach(() => {
  while (temporary.length) fs.rmSync(temporary.pop()!, { recursive: true, force: true });
});

function gate(cwd: string): number {
  try {
    execFileSync(process.execPath, [path.resolve("scripts/check-reviewed.mjs")], { cwd, encoding: "utf8" });
    return 0;
  } catch (err) {
    return (err as { status: number }).status;
  }
}

describe("question in, unpublishable draft out", () => {
  it("retrieves, drafts, checks and writes a file the build refuses", async () => {
    const client = fakeRpc({
      match_chunks_by_embedding: [
        chunkRow({ id: "psalm", source_slug: "web-bible", source_title: "World English Bible", source_author: null, ref: "Psalm 73:1-3", book: "Psalms", chapter_num: 73, verse_start: 1, verse_end: 3, text: "Truly God is good to Israel, to those who are pure in heart. But as for me, my feet were almost gone." }),
        chunkRow({ id: "augustine", source_slug: "augustine-confessions", source_title: "The Confessions of Saint Augustine", source_author: "Augustine of Hippo", chapter: "Book 6", ref: "Book 6", text: "I was in doubt about all things, and wavering between them all." }),
      ],
      match_chunks_by_text: [chunkRow({ id: "augustine", source_slug: "augustine-confessions", source_title: "The Confessions of Saint Augustine", source_author: "Augustine of Hippo", chapter: "Book 6", ref: "Book 6", text: "I was in doubt about all things, and wavering between them all." })],
    });

    // 1. Retrieve. The query embedding is injected; nothing loads a model.
    const chunks = await search(QUESTION, { client, embedQuery: async () => [0.1, 0.2], limit: 8 });
    expect(chunks.map((c) => c.sourceSlug)).toContain("web-bible");
    // Fusion puts the chunk both retrievers found first.
    expect(chunks[0].id).toBe("augustine");
    expect(chunks[0].matchedBy).toBe("both");

    // 2. Build the prompt: stable prefix apart, question last.
    const citations = citationMap(chunks);
    const user = buildUserMessage({
      question: QUESTION,
      chunks,
      pointers: [{ slug: "keller-reason-for-god", title: "The Reason for God", author: "Timothy Keller", year: 2008 }],
    });
    expect(AUTHORING_SYSTEM_PROMPT).not.toContain(QUESTION);
    expect(user.trimEnd().endsWith("</question>")).toBe(true);

    // 3. Draft, 4. check.
    const result = reviewDraft(parseDraft(REPLY), chunks, citations, [
      { slug: "web-bible", quoteMaxWords: null },
      { slug: "augustine-confessions", quoteMaxWords: null },
    ]);
    expect(result.valid).toBe(true);
    expect(result.citations.used).toEqual(["S1", "S2"]);
    expect(result.sources).toEqual(["augustine-confessions", "web-bible"]);
    expect(result.words).toBeGreaterThanOrEqual(300);

    // 5. Write it where the build would find it.
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "myfaithexperience-pipeline-"));
    temporary.push(root);
    const file = path.join(root, "content", "questions", `${slugFor(QUESTION)}.mdx`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      renderMdx({
        question: QUESTION,
        result,
        citations,
        provider: "deepseek",
        model: "a-model-the-vendor-named",
        draftedAt: new Date("2026-09-17T21:00:00.000Z"),
      }),
    );

    const written = fs.readFileSync(file, "utf8");
    const { data } = matter(written);
    expect(data.reviewed).toBe(false);
    expect(written).toContain("**Unreviewed draft.**");
    expect(written).toContain("World English Bible — Psalm 73:1-3");
    expect(written).toContain("The Confessions of Saint Augustine — Augustine of Hippo — Book 6");

    // 6. The build refuses it, and keeps refusing until somebody reads it.
    expect(gate(root)).toBe(1);
    fs.writeFileSync(file, written.replace("reviewed: false", "reviewed: true"));
    expect(gate(root)).toBe(0);
  });

  it("refuses to call a draft valid when its citation resolves to nothing", async () => {
    const client = fakeRpc({ match_chunks_by_text: [chunkRow({ id: "only" })] });
    const chunks = await search(QUESTION, { client, embedQuery: async () => [0], limit: 8 });
    const citations = citationMap(chunks);
    const result = reviewDraft(parseDraft(REPLY), chunks, citations);
    expect(result.valid).toBe(false);
    expect(result.citations.unknown).toEqual(["S2"]);
    const mdx = renderMdx({
      question: QUESTION,
      result,
      citations,
      provider: "deepseek",
      model: "m",
      draftedAt: new Date(),
    });
    expect(mdx).toContain("**Citation problem:**");
  });
});
