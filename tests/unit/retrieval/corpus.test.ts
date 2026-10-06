// @vitest-environment node
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import {
  RightsCheckError,
  checkCcelRights,
  checkGutenbergRights,
  cleanCcel,
  cleanGutenberg,
  extractVpl,
  titleCase,
} from "@/lib/retrieval/corpus";
import { toBlocks } from "@/lib/retrieval/chunk";
import { parseManifest } from "@/lib/retrieval/manifest";

const gutenberg = (header: string, body: string) =>
  `${header}\n\n*** START OF THE PROJECT GUTENBERG EBOOK TEST ***\n\n${body}\n\n*** END OF THE PROJECT GUTENBERG EBOOK TEST ***\n\nLicence boilerplate that is not the book.\n`;

describe("checkGutenbergRights", () => {
  it("refuses a Gutenberg eBook marked COPYRIGHTED when the manifest says public-domain", () => {
    // Exactly the #5657 case: a 2002 edition of a 17th-century book.
    const raw = gutenberg("*** This is a COPYRIGHTED Project Gutenberg eBook. Details Below. ***", "Text.");
    expect(() => checkGutenbergRights(raw, "public-domain")).toThrow(RightsCheckError);
    expect(() => checkGutenbergRights(raw, "public-domain")).toThrow(/modern edition/);
  });

  it("passes an unmarked eBook, and does not second-guess a licensed source", () => {
    expect(() => checkGutenbergRights(gutenberg("Title: A Book", "Text."), "public-domain")).not.toThrow();
    const marked = gutenberg("*** This is a COPYRIGHTED Project Gutenberg eBook. ***", "Text.");
    expect(() => checkGutenbergRights(marked, "licensed")).not.toThrow();
  });
});

describe("cleanGutenberg", () => {
  it("keeps only the book, between the markers", () => {
    const out = cleanGutenberg(gutenberg("Title: A Book", "The first line of the book."));
    expect(out).toBe("The first line of the book.");
    expect(out).not.toContain("boilerplate");
  });

  it("turns standalone capitals into headings at the right level", () => {
    const out = cleanGutenberg(
      gutenberg(
        "",
        "BOOK I\n\nCHAPTER III\n\nFIRST CONVERSATION.\n\nThe first time I saw Brother Lawrence was upon the 3rd of August.",
      ),
    );
    expect(out.split("\n\n")).toEqual([
      "# Book I",
      "### Chapter III",
      "## First Conversation",
      "The first time I saw Brother Lawrence was upon the 3rd of August.",
    ]);
  });

  it("joins a two-line heading, and drops a title page or contents list", () => {
    const out = cleanGutenberg(
      gutenberg(
        "",
        "THE FIRST BOOK\nADMONITIONS PROFITABLE FOR THE SPIRITUAL LIFE\n\nONE\nTWO\nTHREE\nFOUR\n\nContents\n\nTHE FIRST BOOK CHAPTER I Of imitation CHAPTER II Of humility CHAPTER III Of truth\n\nReal text.",
      ),
    );
    expect(out.split("\n\n")).toEqual(["# The First Book: Admonitions Profitable for the Spiritual Life", "Real text."]);
  });

  it("does not mistake a paragraph ending in a capitalised word for a heading", () => {
    const out = cleanGutenberg(gutenberg("", "by doing little things for the love of\nGOD."));
    expect(out).toBe("by doing little things for the love of GOD.");
  });

  it("strips Gutenberg's _emphasis_ so it does not end up in quotations", () => {
    expect(cleanGutenberg(gutenberg("", "that _habitual sense of_ GOD'S _Presence_, which"))).toBe(
      "that habitual sense of GOD'S Presence, which",
    );
  });

  it("refuses a file with no markers", () => {
    expect(() => cleanGutenberg("Just some text.")).toThrow(/START\/END/);
  });

  it("produces headings the chunker reads", () => {
    const blocks = toBlocks(cleanGutenberg(gutenberg("", "BOOK I\n\nCHAPTER II\n\nText under it.")));
    expect(blocks[0]).toMatchObject({ chapter: "Book I", section: "Chapter II", text: "Text under it." });
  });
});

describe("titleCase", () => {
  it("keeps roman numerals and lower-cases small words", () => {
    expect(titleCase("BOOK XIII")).toBe("Book XIII");
    expect(titleCase("THE FOURTH BOOK OF THE SACRAMENT OF THE ALTAR")).toBe("The Fourth Book of the Sacrament of the Altar");
    expect(titleCase("SECOND LETTER.")).toBe("Second Letter");
  });
});

const CCEL = `     __________________________________________________________________

           Title: Morning and Evening: Daily Readings
      Creator(s): Spurgeon, Charles Haddon
          Rights: Public Domain
     __________________________________________________________________

Morning and Evening: Daily Readings

   [Here's an idea submitted by a reader: set your browser start page to
   [1]http://www.ccel.org/ccel/spurgeon/morneve.today.html.]
     __________________________________________________________________

                                    January

   [2]1st, [3]2nd, [4]3rd
     __________________________________________________________________

Morning, January 1

   [33]Go To Evening Reading

   "They did eat of the fruit of the land of Canaan that year."

  Joshua 5:12

   Israel's weary wanderings were all over, and the promised rest was
   attained.
     __________________________________________________________________

Index of Scripture References

   Genesis
   [40]1:3   [41]3:15

            This document is from the Christian Classics Ethereal
               Library at Calvin College, http://www.ccel.org,
                   generated on demand from ThML source.

References

   1. http://www.ccel.org/ccel/spurgeon/morneve.today.html
`;

describe("checkCcelRights", () => {
  it("requires CCEL's own public-domain statement for a public-domain source", () => {
    expect(() => checkCcelRights(CCEL, "public-domain")).not.toThrow();
    expect(() => checkCcelRights(CCEL.replace("Public Domain", "Copyrighted"), "public-domain")).toThrow(RightsCheckError);
  });
});

describe("cleanCcel", () => {
  const out = cleanCcel(CCEL);

  it("keeps the readings under their headings", () => {
    expect(out.split("\n\n")).toEqual([
      "## Morning and Evening: Daily Readings",
      "## Morning, January 1",
      '"They did eat of the fruit of the land of Canaan that year."',
      "Joshua 5:12",
      "Israel's weary wanderings were all over, and the promised rest was attained.",
    ]);
  });

  it("drops the metadata, navigation, link numbers, editorial notes, footer and reference list", () => {
    for (const noise of ["Title:", "Go To", "[33]", "1st, 2nd", "January\n", "Here's an idea", "Calvin College", "References", "Index of", "Genesis", "http://"]) {
      expect(out).not.toContain(noise);
    }
  });

  it("makes each catechism question its own heading", () => {
    const catechism = cleanCcel(
      "          Title: The Westminster Shorter Catechism\n     ______________________________\n\n   Q1: What is the chief end of man?\n\n   A1: Man's chief end is to glorify God.\n\n   Q2: What rule hath God given?\n",
    );
    expect(catechism.split("\n\n")).toEqual([
      "## Q1",
      "Q1: What is the chief end of man?",
      "A1: Man's chief end is to glorify God.",
      "## Q2",
      "Q2: What rule hath God given?",
    ]);
  });
});

describe("extractVpl", () => {
  it("keeps the 66 books, reports what it dropped, and reads both code spellings", () => {
    const result = extractVpl(fs.readFileSync("tests/fixtures/sample-pd_vpl.zip"), "public-domain");
    expect(result.kept).toBe(3);
    expect(result.dropped).toBe(1);
    expect(result.droppedBooks).toEqual(["TOB"]);
    expect(result.text).toContain("PHP 4:6");
    expect(result.text).toContain("PHI 4:7");
    expect(result.text).not.toContain("Tobit");
  });

  it("refuses a translation whose own notice does not say public domain", () => {
    expect(() => extractVpl(fs.readFileSync("tests/fixtures/sample-copyright_vpl.zip"), "public-domain")).toThrow(
      /does not say it is in the public domain/,
    );
  });
});

describe("the manifest's fetch block", () => {
  it("is refused on an in-copyright source", () => {
    expect(() =>
      parseManifest({
        sources: [
          {
            slug: "keller",
            title: "The Reason for God",
            licence: "reference-only",
            fetch: { adapter: "gutenberg", url: "https://example.org/keller.txt" },
          },
        ],
      }),
    ).toThrow(/never fetched/);
  });

  it("names an adapter the fetcher knows", () => {
    expect(() =>
      parseManifest({
        sources: [{ slug: "x", title: "X", licence: "own", path: "x", fetch: { adapter: "ftp", url: "https://example.org" } }],
      }),
    ).toThrow();
  });
});
