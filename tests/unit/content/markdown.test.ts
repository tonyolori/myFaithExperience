// @vitest-environment node
import { describe, expect, it } from "vitest";
import { headingId, parseInline, parseMarkdown } from "@/lib/content/markdown";

describe("parseMarkdown", () => {
  it("reads the shapes a sermon note uses", () => {
    const blocks = parseMarkdown(
      [
        "Opening line",
        "carries on here.",
        "",
        "## Key truths",
        "",
        "1. God is faithful.",
        "2. We can rest.",
        "   Even on hard days.",
        "",
        "- a bullet",
        "",
        "> Be still, and know.",
        "",
        "---",
        "",
        "#### Small heading",
      ].join("\n"),
    );
    expect(blocks).toEqual([
      { kind: "paragraph", text: "Opening line carries on here." },
      { kind: "heading", level: 2, text: "Key truths", id: "key-truths" },
      { kind: "list", ordered: true, start: 1, items: ["God is faithful.", "We can rest. Even on hard days."] },
      { kind: "list", ordered: false, start: 1, items: ["a bullet"] },
      { kind: "quote", text: "Be still, and know." },
      { kind: "rule" },
      { kind: "heading", level: 4, text: "Small heading", id: "small-heading" },
    ]);
  });

  it("keeps a list's starting number, for points with prose between them", () => {
    expect(parseMarkdown("2. When?\n\nBecause.\n\n3. Where?")).toEqual([
      { kind: "list", ordered: true, start: 2, items: ["When?"] },
      { kind: "paragraph", text: "Because." },
      { kind: "list", ordered: true, start: 3, items: ["Where?"] },
    ]);
  });

  it("starts headings at h2, because the page title is the h1", () => {
    expect(parseMarkdown("# Top")[0]).toMatchObject({ kind: "heading", level: 2 });
  });

  it("gives repeated headings distinct ids", () => {
    const ids = parseMarkdown("## Prayer\n\ntext\n\n## Prayer").flatMap((b) => (b.kind === "heading" ? [b.id] : []));
    expect(ids).toEqual(["prayer", "prayer-2"]);
  });
});

describe("headingId", () => {
  it("matches what a citation's section turns into", () => {
    expect(headingId("Walking by faith, not sight")).toBe("walking-by-faith-not-sight");
    expect(headingId("God’s promises")).toBe("gods-promises");
  });
});

describe("parseInline", () => {
  it("reads bold, italics and links", () => {
    expect(parseInline("He is **faithful** and *near*, see [Psalm 23](/ask/psalm-23).")).toEqual([
      { kind: "text", text: "He is " },
      { kind: "strong", children: [{ kind: "text", text: "faithful" }] },
      { kind: "text", text: " and " },
      { kind: "em", children: [{ kind: "text", text: "near" }] },
      { kind: "text", text: ", see " },
      { kind: "link", href: "/ask/psalm-23", children: [{ kind: "text", text: "Psalm 23" }] },
      { kind: "text", text: "." },
    ]);
  });

  it("refuses a script link and keeps its text", () => {
    expect(parseInline("[click](javascript:alert(1))")).toEqual([
      { kind: "text", text: "[click](javascript:alert(1)" },
      { kind: "text", text: ")" },
    ]);
  });

  it("leaves a lone asterisk alone", () => {
    expect(parseInline("5 * 3 = 15")).toEqual([{ kind: "text", text: "5 * 3 = 15" }]);
  });
});
