// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  LicenceViolationError,
  assertLicenceClean,
  checkLicence,
  findVerbatimQuotes,
  pointerCitation,
  quotableOnly,
  quotedSpans,
} from "@/lib/retrieval/licence";
import { chunk } from "@/tests/fakes/fakeRetrieval";

const SENTENCE =
  "He was more united to God in his ordinary occupations than when he left them for devotion";

describe("findVerbatimQuotes", () => {
  it("finds a run of shared words even after it has been re-punctuated", () => {
    const source = chunk({ text: `${SENTENCE}.` });
    const quotes = findVerbatimQuotes(`As he put it, "${SENTENCE.toUpperCase()}!"`, [source]);
    expect(quotes).toHaveLength(1);
    expect(quotes[0].chunkId).toBe(source.id);
    expect(quotes[0].words).toBe(17);
  });

  it("ignores short coincidences", () => {
    const source = chunk({ text: `${SENTENCE}.` });
    expect(findVerbatimQuotes("He was more united to God, I think.", [source])).toEqual([]);
  });
});

describe("checkLicence", () => {
  it("refuses any quotation from a tier that may not be quoted", () => {
    // reference-only chunks cannot exist in the database — the schema forbids
    // them — so this is the same rule one layer up, where it is visible.
    const keller = chunk({
      sourceSlug: "keller-reason-for-god",
      licence: "reference-only",
      text: `${SENTENCE}.`,
    });
    const violations = checkLicence(`The book says: "${SENTENCE}."`, [keller]);
    expect(violations.map((v) => v.kind)).toContain("not-quotable");
    expect(violations[0].sourceSlug).toBe("keller-reason-for-god");
  });

  it("passes a public-domain quotation through", () => {
    const lawrence = chunk({ text: `${SENTENCE}.` });
    expect(checkLicence(`Brother Lawrence: "${SENTENCE}."`, [lawrence])).toEqual([]);
  });

  it("holds a licensed source to the word limit in the manifest", () => {
    const licensed = chunk({ sourceSlug: "a-licensed-book", licence: "licensed", text: `${SENTENCE}.` });
    const output = `They write: "${SENTENCE}."`;
    expect(checkLicence(output, [licensed], [{ slug: "a-licensed-book", quoteMaxWords: 40 }])).toEqual([]);
    const tooMuch = checkLicence(output, [licensed], [{ slug: "a-licensed-book", quoteMaxWords: 10 }]);
    expect(tooMuch.map((v) => v.kind)).toEqual(["over-limit"]);
    expect(tooMuch[0].detail).toContain("allows 10");
  });

  it("refuses to quote a licensed source whose terms nobody wrote down", () => {
    const licensed = chunk({ sourceSlug: "a-licensed-book", licence: "licensed", text: `${SENTENCE}.` });
    const violations = checkLicence(`"${SENTENCE}."`, [licensed], [{ slug: "a-licensed-book", quoteMaxWords: null }]);
    expect(violations.map((v) => v.kind)).toEqual(["no-limit-recorded"]);
  });

  it("catches a quotation that matches no retrieved chunk", () => {
    const lawrence = chunk({ text: `${SENTENCE}.` });
    const invented = `Keller puts it well: "The alternative to God is not freedom but another master entirely."`;
    const violations = checkLicence(invented, [lawrence]);
    expect(violations.map((v) => v.kind)).toEqual(["ungrounded-quotation"]);
  });

  it("checks quotations in curly quotes, which is what models write", () => {
    const lawrence = chunk({ text: `${SENTENCE}.` });
    const invented = "Keller puts it well: \u201cThe alternative to God is not freedom but another master entirely.\u201d";
    expect(quotedSpans(invented)).toHaveLength(1);
    expect(checkLicence(invented, [lawrence]).map((v) => v.kind)).toEqual(["ungrounded-quotation"]);
  });

  it("treats curly and straight apostrophes as the same, so a faithful quotation passes", () => {
    const bible = chunk({
      sourceSlug: "web-bible",
      text: "10 Don\u2019t you be afraid, for I am with you. Don\u2019t be dismayed, for I am your God.",
    });
    const typed = 'He says, "Don\'t you be afraid, for I am with you. Don\'t be dismayed" [S1].';
    const curly = "He says, \u201cDon\u2019t you be afraid, for I am with you. Don\u2019t be dismayed\u201d [S1].";
    expect(checkLicence(typed, [bible])).toEqual([]);
    expect(checkLicence(curly, [bible])).toEqual([]);
  });

  it("ignores an editor's footnote markers inside the source", () => {
    // The live eval's one licence failure: à Kempis, quoted faithfully.
    const kempis = chunk({
      sourceSlug: "a-kempis-imitation",
      text: "5. O Lord my God, be not Thou far from me, my God, haste Thee to help me,(1) for many thoughts and great fears have risen up against me, afflicting my soul.",
    });
    const quoted = "\u201cO Lord my God, be not Thou far from me, my God, haste Thee to help me, for many thoughts and great fears have risen up against me, afflicting my soul.\u201d [S8]";
    expect(checkLicence(quoted, [kempis])).toEqual([]);
  });

  it("reads a markdown blockquote as a quotation", () => {
    expect(quotedSpans("> a line of somebody else's prose, at length")).toHaveLength(1);
  });
});

describe("assertLicenceClean", () => {
  it("throws with every violation attached", () => {
    const keller = chunk({ sourceSlug: "keller-reason-for-god", licence: "reference-only", text: `${SENTENCE}.` });
    try {
      assertLicenceClean(`"${SENTENCE}."`, [keller]);
      expect.unreachable("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(LicenceViolationError);
      expect((err as LicenceViolationError).violations[0].kind).toBe("not-quotable");
    }
  });
});

describe("quotableOnly", () => {
  it("keeps the three quotable tiers and drops reference-only", () => {
    const chunks = [
      chunk({ licence: "public-domain" }),
      chunk({ licence: "licensed" }),
      chunk({ licence: "own" }),
      chunk({ licence: "reference-only" }),
    ];
    expect(quotableOnly(chunks).map((c) => c.licence)).toEqual(["public-domain", "licensed", "own"]);
  });
});

describe("pointerCitation", () => {
  it("is a title and an author, never text", () => {
    expect(pointerCitation({ title: "The Reason for God", author: "Timothy Keller", year: 2008 })).toBe(
      "Timothy Keller, The Reason for God (2008)",
    );
  });
});
