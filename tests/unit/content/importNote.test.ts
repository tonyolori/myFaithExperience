// @vitest-environment node
import { describe, expect, it } from "vitest";
import { type PdfLine, type PdfPage, pagesToMarkdown, slugForNote } from "@/lib/content/importNote";

/** Lines laid out the way a Word export sets them: 20pt leading, 30pt between paragraphs. */
function page(number: number, rows: (string | { text: string; x?: number; size?: number; gap?: number; cells?: number })[]): PdfPage {
  let y = 720;
  const lines: PdfLine[] = rows.map((row) => {
    const r = typeof row === "string" ? { text: row } : row;
    y -= r.gap ?? 20;
    const x = r.x ?? 72;
    const full = r.text.length > 60;
    return { text: r.text, x, xEnd: full ? 530 : x + r.text.length * 5, y, size: r.size ?? 12, cells: r.cells ?? 1 };
  });
  return { number, lines };
}

const LONG_A = "Muslims are people who follow or practice Islam, a religion teaching that there is";
const LONG_B = "only one God and that Mohammed is his last messenger, as the manual sets out here.";

describe("pagesToMarkdown", () => {
  it("drops the cover and the contents, and keeps the listed sections as headings", () => {
    const result = pagesToMarkdown([
      page(1, ["FINDING SALAAM’S TRAINING MANUAL"]),
      page(2, ["TABLE OF CONTENT", "1. The Call", "1.1 Who are Muslims", "1.2 What do Muslims believe about Jesus"]),
      page(3, [
        { text: "CHAPTER 1", size: 16 },
        { text: "THE CALL", size: 16, gap: 36 },
        { text: "1.1 Who are Muslims?", gap: 32 },
        { text: LONG_A, gap: 30 },
        LONG_B,
      ]),
    ]);
    expect(result.skippedPages).toEqual([2]);
    expect(result.markdown).toBe(`## Chapter 1: The call\n\n### 1.1 Who are Muslims?\n\n${LONG_A} ${LONG_B}\n`);
  });

  it("mends a paragraph a page break cut, and a word hyphenated across lines", () => {
    const result = pagesToMarkdown([
      page(1, [LONG_A, "and the Qur’an, which they hold to be the final reve-"]),
      page(2, ["lation of God and unaltered since, as the opening chapter of the manual explains."]),
    ]);
    expect(result.markdown).toBe(
      `${LONG_A} and the Qur’an, which they hold to be the final revelation of God and unaltered since, as the opening chapter of the manual explains.\n`,
    );
  });

  it("keeps a document's own list numbers when prose separates the points", () => {
    const result = pagesToMarkdown([
      page(1, [
        "1. Who Corrupted The Bible?",
        { text: "Bear in mind that over 40 human authors wrote the whole Bible at different", gap: 30 },
        "periods, and all of them agree on the one message running through it from start to end.",
        { text: "2. When Was The Bible Corrupted?", gap: 30 },
      ]),
    ]);
    expect(result.markdown).toBe(
      "1. Who Corrupted The Bible?\n\nBear in mind that over 40 human authors wrote the whole Bible at different periods, and all of them agree on the one message running through it from start to end.\n\n2. When Was The Bible Corrupted?\n",
    );
  });

  it("turns bullets into a list and lowers a shouted heading to sentence case, keeping proper nouns", () => {
    const result = pagesToMarkdown([
      page(1, [
        "GROWTH RATE OF THE ISLAM RELIGION",
        "Christianity is still the largest religion today, but Islam is the fastest growing one.",
        { text: "• The sun manifests itself as matter, light and warmth.", gap: 30 },
        "• Water can appear in three states.",
      ]),
    ]);
    expect(result.markdown).toBe(
      "## Growth rate of the Islam religion\n\nChristianity is still the largest religion today, but Islam is the fastest growing one.\n\n- The sun manifests itself as matter, light and warmth.\n- Water can appear in three states.\n",
    );
  });

  it("sets a right-aligned reference apart from the prose around it", () => {
    const result = pagesToMarkdown([
      page(1, [
        "“Go ye therefore, and teach all nations, baptizing them in the name of the Father.”",
        { text: "(Matthew 28:19)", x: 458 },
        "We are to make disciples of ALL nations, teaching them to observe all that He has taught us.",
      ]),
    ]);
    expect(result.markdown.split("\n\n")).toHaveLength(3);
    expect(result.markdown).toContain("\n\n(Matthew 28:19)\n\n");
  });

  it("names the pages that hold a table", () => {
    const row = { text: "Plato 1,200 years later 7", cells: 3 };
    expect(pagesToMarkdown([page(1, [LONG_A]), page(2, [row, row, row])]).tablePages).toEqual([2]);
  });
});

describe("slugForNote", () => {
  it("makes a file name from a title", () => {
    expect(slugForNote("Finding Salaam’s Training Manual")).toBe("finding-salaams-training-manual");
  });
});
