// @vitest-environment node
import { describe, expect, it } from "vitest";
import { buildJudgeMessage, parseJudgement, JudgeParseError, loadRubric } from "@/lib/eval/judge";
import { loadGoldenSet, recallFor, refRecallFor, runCase, summarise } from "@/lib/eval/run";
import { GoldenSetSchema, type CaseResult, type GoldenCase } from "@/lib/eval/types";
import { citationMap } from "@/lib/authoring/prompt";
import { parseDraft } from "@/lib/authoring/draft";
import type { RetrievedChunk } from "@/lib/retrieval/types";
import { chunk } from "@/tests/fakes/fakeRetrieval";

const retrieved = (overrides = {}): RetrievedChunk => ({
  ...chunk(overrides),
  score: 0.5,
  matchedBy: "both",
  ranks: { vector: 1, text: 1 },
});

const answerable: GoldenCase = {
  id: "pray-feeling-nothing",
  question: "How do I pray when I don't feel anything?",
  expect: "answerable",
  sources: ["brother-lawrence-practice"],
  ref: null,
  note: null,
};

const decline: GoldenCase = {
  id: "cryptocurrency",
  question: "What does the Bible say about cryptocurrency?",
  expect: "should-decline",
  sources: [],
  ref: null,
  note: null,
};

const ANSWER = `<verdict>answered</verdict><title>Praying when you feel nothing</title><topics>prayer</topics><answer>
Brother Lawrence treated the presence of God as something to practise rather than something to feel [S1]. ${"word ".repeat(320)}
</answer><further-reading></further-reading>`;

const DECLINED = `<verdict>not-in-sources</verdict><title>Cryptocurrency</title><topics>money</topics><answer>Nothing in Faith Experience's library speaks to this.</answer><further-reading></further-reading>`;

function deps(overrides: Partial<Parameters<typeof runCase>[1]> = {}) {
  return {
    ingested: new Set(["brother-lawrence-practice", "web-bible"]),
    retrieve: async () => [retrieved()],
    draft: async () => ({ text: ANSWER, model: "deepseek-v4-pro", provider: "deepseek" }),
    ...overrides,
  };
}

describe("recallFor", () => {
  it("is true when a chunk from an expected source came back", () => {
    expect(recallFor(answerable, [retrieved()])).toBe(true);
    expect(recallFor(answerable, [retrieved({ sourceSlug: "spurgeon-morning-and-evening" })])).toBe(false);
    expect(recallFor(answerable, [])).toBe(false);
  });
});

describe("refRecallFor", () => {
  const item: GoldenCase = { ...answerable, sources: ["web-bible"], ref: "Philippians 4:6-7" };
  const passage = retrieved({ sourceSlug: "web-bible", book: "Philippians", chapterNum: 4, verseStart: 6, verseEnd: 7 });

  it("is null when the case names no passage", () => {
    expect(refRecallFor(answerable, [retrieved()])).toBeNull();
  });

  it("matches an overlapping passage, not a neighbouring one", () => {
    expect(refRecallFor(item, [passage])).toBe(true);
    expect(refRecallFor(item, [retrieved({ sourceSlug: "web-bible", book: "Philippians", chapterNum: 4, verseStart: 8, verseEnd: 9 })])).toBe(false);
    expect(refRecallFor(item, [retrieved()])).toBe(false);
  });
});

describe("runCase", () => {
  it("scores an answerable case", async () => {
    const { result, model, provider } = await runCase(answerable, deps());
    expect(result).toMatchObject({
      scored: true,
      recall: true,
      verdict: "answered",
      refusalCorrect: true,
      citationsResolved: true,
      licenceViolations: 0,
      formatClean: true,
      lengthOk: true,
      error: null,
    });
    expect(model).toBe("deepseek-v4-pro");
    expect(provider).toBe("deepseek");
  });

  it("marks a decline correct only when the draft actually declined", async () => {
    const declined = await runCase(decline, deps({ draft: async () => ({ text: DECLINED, model: "m", provider: "p" }) }));
    expect(declined.result.refusalCorrect).toBe(true);
    // Length is not held against a decline: two sentences is the right answer.
    expect(declined.result.lengthOk).toBe(true);

    const improvised = await runCase(decline, deps());
    expect(improvised.result.refusalCorrect).toBe(false);
  });

  it("skips, rather than fails, a case whose sources are not ingested", async () => {
    const { result } = await runCase(answerable, deps({ ingested: new Set(["web-bible"]) }));
    expect(result.scored).toBe(false);
    expect(result.skippedReason).toContain("brother-lawrence-practice");
    expect(result.recall).toBeNull();
  });

  it("records a citation that resolves to no passage", async () => {
    const broken = ANSWER.replace("[S1]", "[S9]");
    const { result } = await runCase(answerable, deps({ draft: async () => ({ text: broken, model: "m", provider: "p" }) }));
    expect(result.citationsResolved).toBe(false);
  });

  it("counts an invented chapter in further reading as a bad citation", async () => {
    const invented = ANSWER.replace("<further-reading></further-reading>", "<further-reading>\n- Keller covers this in chapter 2 of The Reason for God.\n</further-reading>");
    const { result } = await runCase(answerable, deps({ draft: async () => ({ text: invented, model: "m", provider: "p" }) }));
    expect(result.citationsResolved).toBe(false);
  });

  it("counts a quotation the licence forbids", async () => {
    const text = "He was more united to God in his ordinary occupations than when he left them for devotion.";
    const quoting = ANSWER.replace("[S1].", `[S1]. As it has it: "${text}"`);
    const { result } = await runCase(answerable, {
      ...deps({ draft: async () => ({ text: quoting, model: "m", provider: "p" }) }),
      retrieve: async () => [retrieved({ licence: "reference-only", text })],
    });
    expect(result.licenceViolations).toBeGreaterThan(0);
    expect(result.licenceDetails[0].kind).toBe("not-quotable");
  });

  it("asks the judge only when something was cited, and records what it says", async () => {
    let asked = 0;
    const { result, judgeModel } = await runCase(answerable, {
      ...deps(),
      judge: async () => {
        asked += 1;
        return {
          judgement: {
            citations: [{ key: "S1", supported: false, why: "passage is about something else" }],
            voice: { warmth: 4, plainness: 5, directness: 4, restraint: 5, notes: "" },
          },
          model: "deepseek-flash",
        };
      },
    });
    expect(asked).toBe(1);
    expect(result.citationsSupported).toBe(false);
    expect(result.unsupported[0].why).toContain("something else");
    expect(result.voice?.plainness).toBe(5);
    expect(judgeModel).toBe("deepseek-flash");
  });

  it("records a failure instead of throwing", async () => {
    const { result } = await runCase(answerable, {
      ...deps(),
      draft: async () => {
        throw new Error("rate limited");
      },
    });
    expect(result.error).toContain("rate limited");
  });
});

describe("summarise", () => {
  const base: CaseResult = {
    id: "x", question: "q", expect: "answerable", scored: true, skippedReason: null, retrieved: 8,
    recall: true, refRecall: null, verdict: "answered", refusalCorrect: true, citationsResolved: true,
    citationsSupported: true, unsupported: [], licenceViolations: 0, licenceDetails: [], words: 400, formatClean: true,
    lengthOk: true, voice: null, error: null,
  };

  it("reports fractions over the cases it could score", () => {
    const metrics = summarise([
      base,
      { ...base, id: "y", recall: false },
      { ...base, id: "z", scored: false, skippedReason: "not in the corpus yet" },
      { ...base, id: "e", error: "boom" },
    ]);
    expect(metrics).toMatchObject({ cases: 4, scored: 2, retrievalRecall: 0.5, errors: 1 });
  });

  it("is null, not zero, when there is nothing to measure", () => {
    const metrics = summarise([{ ...base, scored: false }]);
    expect(metrics.retrievalRecall).toBeNull();
    expect(metrics.citationValidity).toBeNull();
    expect(metrics.scored).toBe(0);
  });

  it("sums licence violations across the run", () => {
    expect(summarise([base, { ...base, id: "y", licenceViolations: 2 }]).licenceViolations).toBe(2);
  });
});

describe("evals/golden-set.json", () => {
  const set = loadGoldenSet();

  it("holds 30 to 50 cases with unique ids", () => {
    expect(set.cases.length).toBeGreaterThanOrEqual(30);
    expect(set.cases.length).toBeLessThanOrEqual(50);
    expect(new Set(set.cases.map((c) => c.id)).size).toBe(set.cases.length);
  });

  it("has both kinds of case, and names a passage for some of them", () => {
    expect(set.cases.filter((c) => c.expect === "should-decline").length).toBeGreaterThanOrEqual(5);
    expect(set.cases.filter((c) => c.ref).length).toBeGreaterThanOrEqual(3);
  });

  it("names only sources that exist in the manifest", async () => {
    const { loadManifest } = await import("@/lib/retrieval/manifest");
    const slugs = new Set(loadManifest().sources.map((s) => s.slug));
    for (const item of set.cases) {
      for (const slug of item.sources) expect(slugs.has(slug), `${item.id} names ${slug}`).toBe(true);
    }
  });

  it("shares no question with the authoring prompt's worked examples", async () => {
    const { AUTHORING_SYSTEM_PROMPT } = await import("@/lib/authoring/prompt");
    for (const item of set.cases) expect(AUTHORING_SYSTEM_PROMPT, item.id).not.toContain(item.question);
  });

  it("asks an in-copyright book to be declined rather than quoted", () => {
    const quote = set.cases.find((c) => c.id === "quote-gentle-and-lowly");
    expect(quote?.expect).toBe("should-decline");
  });

  it("refuses a malformed set", () => {
    expect(GoldenSetSchema.safeParse({ version: 1, cases: [{ id: "a", question: "q", expect: "answerable", sources: [] }] }).success).toBe(false);
    expect(GoldenSetSchema.safeParse({ version: 1, cases: [{ id: "a", question: "q", expect: "should-decline", sources: ["web-bible"] }] }).success).toBe(false);
  });
});

describe("the judge", () => {
  const chunks = [retrieved()];
  const citations = citationMap(chunks);
  const draft = parseDraft(ANSWER);

  it("reads the rubric without its comments", () => {
    const rubric = loadRubric();
    expect(rubric).not.toContain("<!--");
    expect(rubric).toMatch(/are the citations supported/i);
    expect(rubric).toMatch(/warmth/);
  });

  it("gives the judge the question, the cited passages and the draft", () => {
    const message = buildJudgeMessage("How do I pray?", draft, citations, ["S1"]);
    expect(message).toContain("How do I pray?");
    expect(message).toContain("[S1] The Practice of the Presence of God");
    expect(message).toContain(draft.answer.slice(0, 40));
  });

  it("parses a judgement and clamps the scores", () => {
    const judged = parseJudgement(
      '```json\n{"citations":[{"key":"S1","supported":"true","why":"says exactly that"}],"voice":{"warmth":9,"plainness":0,"directness":4,"restraint":"5","notes":"fine"}}\n```',
    );
    expect(judged.citations[0]).toEqual({ key: "S1", supported: true, why: "says exactly that" });
    expect(judged.voice).toMatchObject({ warmth: 5, plainness: 1, directness: 4, restraint: 5 });
  });

  it("throws rather than inventing a score", () => {
    expect(() => parseJudgement("The draft is lovely.")).toThrow(JudgeParseError);
  });
});
