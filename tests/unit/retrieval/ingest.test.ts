// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readEpub, xhtmlToText } from "@/lib/retrieval/epub";
import {
  IngestError,
  buildDrafts,
  embedInput,
  planIngest,
  readAllPages,
  readSourceText,
  sourceFiles,
} from "@/lib/retrieval/ingest";
import { parseManifest } from "@/lib/retrieval/manifest";
import type { ChunkDraft } from "@/lib/retrieval/chunk";

const source = (overrides: Record<string, unknown> = {}) =>
  parseManifest({
    sources: [
      {
        slug: "brother-lawrence-practice",
        title: "The Practice of the Presence of God",
        author: "Brother Lawrence",
        licence: "public-domain",
        path: "brother-lawrence-practice",
        ...overrides,
      },
    ],
  }).sources[0];

const temporary: string[] = [];
function tempCorpus(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "myfaithexperience-ingest-"));
  temporary.push(root);
  for (const [name, body] of Object.entries(files)) {
    const full = path.join(root, "sources", name);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, body);
  }
  return root;
}
afterEach(() => {
  while (temporary.length) fs.rmSync(temporary.pop()!, { recursive: true, force: true });
});

describe("sourceFiles", () => {
  it("reads a directory in name order and ignores what it cannot parse", () => {
    const root = tempCorpus({
      "brother-lawrence-practice/02-letters.md": "# Letters\n\nSecond.",
      "brother-lawrence-practice/01-conversations.txt": "Conversation 1\n\nFirst.",
      "brother-lawrence-practice/cover.jpg": "not text",
    });
    const files = sourceFiles(source(), root).map((f) => path.basename(f));
    expect(files).toEqual(["01-conversations.txt", "02-letters.md"]);
  });

  it("skips files whose names start with an underscore", () => {
    const root = tempCorpus({
      "brother-lawrence-practice/_template.md": "# Template",
      "brother-lawrence-practice/letters.md": "# Letters\n\nText.",
    });
    expect(sourceFiles(source(), root).map((f) => path.basename(f))).toEqual(["letters.md"]);
  });

  it("lets our own folder be empty, but not a book's", () => {
    const root = tempCorpus({ "notes/_template.md": "# Template" });
    expect(sourceFiles(source({ slug: "myfaithexperience-notes", licence: "own", path: "notes" }), root)).toEqual([]);
    expect(() => sourceFiles(source({ path: "notes" }), root)).toThrow(IngestError);
  });

  it("says where it looked when the text is not there", () => {
    const root = tempCorpus({ "somewhere-else/a.txt": "x" });
    expect(() => sourceFiles(source(), root)).toThrow(IngestError);
    expect(() => sourceFiles(source(), root)).toThrow(/The manifest says the text lives there/);
  });
});

describe("readSourceText", () => {
  it("strips frontmatter and keeps the title as a heading", () => {
    const root = tempCorpus({
      "myfaithexperience-prayers/anxious.mdx": "---\ntitle: A prayer for anxious nights\ntopics:\n  - anxiety\n---\n\nLord, the house is quiet but my mind is not.",
    });
    const text = readSourceText([path.join(root, "sources/myfaithexperience-prayers/anxious.mdx")]);
    expect(text).toBe("# A prayer for anxious nights\n\nLord, the house is quiet but my mind is not.");
    expect(text).not.toContain("topics");
  });

  it("keeps a note's title as the chapter by turning its own headings into sections", () => {
    const root = tempCorpus({
      "notes/rest.md": "---\ntitle: Rest for the weary\n---\n\n# Opening\n\nCome.\n\n## Key truths\n\n1. Rest is a gift.\n\n### Detail\n\nMore.",
    });
    const text = readSourceText([path.join(root, "sources/notes/rest.md")]);
    expect(text).toBe("# Rest for the weary\n\n### Opening\n\nCome.\n\n### Key truths\n\n1. Rest is a gift.\n\n### Detail\n\nMore.");
    const drafts = buildDrafts(source({ slug: "myfaithexperience-notes", licence: "own", path: "notes" }), text).drafts;
    expect(drafts.every((d) => d.chapter === "Rest for the weary")).toBe(true);
    expect(drafts[0].ref).toBe("Rest for the weary, Opening");
  });

  it("reads an EPUB in spine order", () => {
    const doc = readEpub(fs.readFileSync("tests/fixtures/sample.epub"));
    expect(doc.title).toBe("A Short Book on Waiting");
    // The spine puts "two.xhtml" first even though the manifest lists it second.
    expect(doc.files).toEqual(["OEBPS/text/two.xhtml", "OEBPS/text/one.xhtml"]);
    expect(doc.text.indexOf("# Chapter One")).toBeLessThan(doc.text.indexOf("# Chapter Two"));
    expect(doc.text).toContain("### A section");
    expect(doc.text).toContain("Waiting is not nothing — it is the work.");
    expect(doc.text).not.toContain("var x");
    expect(doc.text).not.toContain("color:red");
  });
});

describe("xhtmlToText", () => {
  it("keeps headings as markdown and decodes entities", () => {
    expect(xhtmlToText("<h2>On Waiting</h2><p>Here &amp; now &#8212; always.</p>")).toBe(
      "# On Waiting\n\nHere & now — always.",
    );
  });
});

describe("buildDrafts", () => {
  it("chunks scripture by passage", () => {
    const { drafts } = buildDrafts(
      source({ slug: "web-bible", title: "World English Bible", isScripture: true, format: "verses", path: "web-bible" }),
      "Philippians 4:6 In nothing be anxious.\n4:7 And the peace of God will guard your hearts.",
    );
    expect(drafts).toHaveLength(1);
    expect(drafts[0].ref).toBe("Philippians 4:6-7");
  });

  it("refuses a verse file with no verses in it", () => {
    expect(() =>
      buildDrafts(
        source({ slug: "web-bible", title: "WEB", isScripture: true, format: "verses", path: "web-bible" }),
        "Just some prose that is not laid out as verses at all.",
      ),
    ).toThrow(/verse-per-line/);
  });
});

describe("embedInput", () => {
  const draft: ChunkDraft = {
    ordinal: 0,
    chapter: "Letter 4",
    section: null,
    book: null,
    chapterNum: null,
    verseStart: null,
    verseEnd: null,
    ref: "Letter 4",
    text: "He was more united to God in his ordinary occupations.",
    tokenCount: 12,
  };

  it("puts the source and position above the text, and leaves the text alone", () => {
    expect(embedInput(source(), draft)).toBe(
      "The Practice of the Presence of God — Letter 4\n\nHe was more united to God in his ordinary occupations.",
    );
  });
});

describe("planIngest", () => {
  const drafts: ChunkDraft[] = [0, 1, 2].map((ordinal) => ({
    ordinal,
    chapter: null,
    section: null,
    book: null,
    chapterNum: null,
    verseStart: null,
    verseEnd: null,
    ref: null,
    text: `chunk ${ordinal}`,
    tokenCount: 3,
  }));
  const fingerprints = new Map([
    [0, "sha-0"],
    [1, "sha-1"],
    [2, "sha-2"],
  ]);

  it("resumes: chunks already written with this model are not embedded again", () => {
    const plan = planIngest(
      drafts,
      [
        { ordinal: 0, text_sha: "sha-0", embed_model: "BAAI/bge-m3" },
        { ordinal: 1, text_sha: "sha-1", embed_model: "BAAI/bge-m3" },
      ],
      { model: "BAAI/bge-m3", fingerprints },
    );
    expect(plan.toReuse.map((d) => d.ordinal)).toEqual([0, 1]);
    expect(plan.toEmbed.map((d) => d.ordinal)).toEqual([2]);
    expect(plan.toDelete).toEqual([]);
  });

  it("re-embeds a chunk whose text changed", () => {
    const plan = planIngest(
      drafts,
      [{ ordinal: 0, text_sha: "an-older-sha", embed_model: "BAAI/bge-m3" }],
      { model: "BAAI/bge-m3", fingerprints },
    );
    expect(plan.toEmbed.map((d) => d.ordinal)).toEqual([0, 1, 2]);
  });

  it("re-embeds everything when the model changed", () => {
    const existing = [0, 1, 2].map((ordinal) => ({
      ordinal,
      text_sha: `sha-${ordinal}`,
      embed_model: "intfloat/multilingual-e5-large",
    }));
    const plan = planIngest(drafts, existing, { model: "BAAI/bge-m3", fingerprints });
    expect(plan.toReuse).toEqual([]);
    expect(plan.toEmbed).toHaveLength(3);
  });

  it("re-embeds everything when asked, even with nothing changed", () => {
    const existing = [0, 1, 2].map((ordinal) => ({
      ordinal,
      text_sha: `sha-${ordinal}`,
      embed_model: "BAAI/bge-m3",
    }));
    const plan = planIngest(drafts, existing, { model: "BAAI/bge-m3", fingerprints, reembed: true });
    expect(plan.toEmbed).toHaveLength(3);
  });

  it("deletes chunks that fell off the end of a shortened text", () => {
    const existing = [0, 1, 2, 3, 4].map((ordinal) => ({
      ordinal,
      text_sha: `sha-${ordinal}`,
      embed_model: "BAAI/bge-m3",
    }));
    const plan = planIngest(drafts, existing, { model: "BAAI/bge-m3", fingerprints });
    expect(plan.toDelete).toEqual([3, 4]);
  });
});

describe("readAllPages", () => {
  it("keeps asking until a short page, so nothing past the API's row cap is missed", async () => {
    const all = Array.from({ length: 2345 }, (_, ordinal) => ({ ordinal }));
    const requests: [number, number][] = [];
    // Behaves like PostgREST with max_rows = 1000: honours the range, never returns more.
    const rows = await readAllPages(async (from, to) => {
      requests.push([from, to]);
      return all.slice(from, Math.min(to + 1, from + 1000));
    });
    expect(rows).toHaveLength(2345);
    expect(requests).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
  });

  it("stops after one request when everything fits", async () => {
    let calls = 0;
    await readAllPages(async () => {
      calls++;
      return [{ ordinal: 0 }];
    });
    expect(calls).toBe(1);
  });
});
