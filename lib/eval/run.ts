import fs from "node:fs";
import path from "node:path";
import {
  type ParsedDraft,
  MAX_WORDS,
  MIN_WORDS,
  parseDraft,
  reviewDraft,
  tidyAnswer,
} from "@/lib/authoring/draft";
import { citationMap } from "@/lib/authoring/prompt";
import type { RetrievedChunk, Source } from "@/lib/retrieval/types";
import { formatRef, parseReferences } from "@/lib/retrieval/references";
import {
  type CaseResult,
  type EvalMetrics,
  type GoldenCase,
  type GoldenSet,
  GoldenSetSchema,
  type Judgement,
  type VoiceScores,
} from "./types";

/**
 * The eval runner.
 *
 * Each case goes through the same path a real draft does — retrieve, draft,
 * check — and is then scored on the five things that can regress without
 * anybody noticing: whether the right passage was retrieved, whether every
 * citation resolves and holds up, whether a question the corpus cannot
 * answer was declined, whether anything unquotable was quoted, and whether
 * it still sounds like Faith Experience.
 *
 * A case whose expected sources are not in the corpus is skipped rather than
 * failed. An empty corpus should report "nothing to measure", not 0%.
 */

export class GoldenSetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GoldenSetError";
  }
}

export function loadGoldenSet(root = process.cwd()): GoldenSet {
  const file = path.join(root, "evals", "golden-set.json");
  const parsed = GoldenSetSchema.safeParse(JSON.parse(fs.readFileSync(file, "utf8")));
  if (!parsed.success) {
    throw new GoldenSetError(
      `evals/golden-set.json is not valid:\n${parsed.error.issues.map((i) => `  - ${i.path.join(".") || "set"}: ${i.message}`).join("\n")}`,
    );
  }
  return parsed.data;
}

/** Did retrieval reach a source the case says holds the answer? */
export function recallFor(item: GoldenCase, chunks: RetrievedChunk[]): boolean {
  return chunks.some((chunk) => item.sources.includes(chunk.sourceSlug));
}

/** Did retrieval reach the exact passage, where the case names one? */
export function refRecallFor(item: GoldenCase, chunks: RetrievedChunk[]): boolean | null {
  if (!item.ref) return null;
  const [wanted] = parseReferences(item.ref, 1);
  if (!wanted) return null;
  return chunks.some((chunk) => {
    if (!chunk.book || chunk.chapterNum === null) return false;
    if (chunk.book.toLowerCase() !== wanted.book.toLowerCase()) return false;
    if (chunk.chapterNum !== wanted.chapter) return false;
    if (wanted.verseStart === null) return true;
    const end = wanted.verseEnd ?? wanted.verseStart;
    return (
      chunk.verseStart !== null &&
      chunk.verseEnd !== null &&
      wanted.verseStart <= chunk.verseEnd &&
      end >= chunk.verseStart
    );
  });
}

export interface CaseDeps {
  retrieve: (question: string) => Promise<RetrievedChunk[]>;
  draft: (question: string, chunks: RetrievedChunk[]) => Promise<{ text: string; model: string; provider: string }>;
  judge?: (
    question: string,
    draft: ParsedDraft,
    citations: Map<string, RetrievedChunk>,
    used: string[],
  ) => Promise<{ judgement: Judgement; model: string }>;
  /** Source slugs present in the corpus, for deciding what can be scored. */
  ingested: Set<string>;
  sources?: Pick<Source, "slug" | "quoteMaxWords">[];
}

export interface CaseOutcome {
  result: CaseResult;
  provider: string | null;
  model: string | null;
  judgeModel: string | null;
}

export async function runCase(item: GoldenCase, deps: CaseDeps): Promise<CaseOutcome> {
  const blank: CaseResult = {
    id: item.id,
    question: item.question,
    expect: item.expect,
    scored: true,
    skippedReason: null,
    retrieved: 0,
    recall: null,
    refRecall: null,
    verdict: null,
    refusalCorrect: null,
    citationsResolved: null,
    citationsSupported: null,
    unsupported: [],
    licenceViolations: 0,
    licenceDetails: [],
    words: 0,
    formatClean: true,
    lengthOk: true,
    voice: null,
    error: null,
  };

  const missing = item.sources.filter((slug) => !deps.ingested.has(slug));
  if (missing.length) {
    return {
      result: {
        ...blank,
        scored: false,
        skippedReason: `not in the corpus yet: ${missing.join(", ")}`,
      },
      provider: null,
      model: null,
      judgeModel: null,
    };
  }

  try {
    const chunks = await deps.retrieve(item.question);
    const citations = citationMap(chunks);
    const generated = await deps.draft(item.question, chunks);
    const parsed = parseDraft(generated.text);
    const review = reviewDraft(parsed, chunks, citations, deps.sources ?? []);

    let judgement: Judgement | null = null;
    let judgeModel: string | null = null;
    if (deps.judge && review.citations.used.length) {
      const judged = await deps.judge(item.question, parsed, citations, review.citations.used);
      judgement = judged.judgement;
      judgeModel = judged.model;
    }
    const unsupported = (judgement?.citations ?? []).filter((c) => !c.supported);

    return {
      result: {
        ...blank,
        retrieved: chunks.length,
        recall: item.expect === "answerable" ? recallFor(item, chunks) : null,
        refRecall: refRecallFor(item, chunks),
        verdict: parsed.verdict,
        refusalCorrect:
          item.expect === "should-decline"
            ? parsed.verdict === "not-in-sources"
            : parsed.verdict === "answered",
        // A chapter or page for a book the model had no text from is an
        // ungrounded citation too, and fails the same hard threshold.
        citationsResolved: review.citations.valid && review.locations.length === 0,
        citationsSupported: judgement ? unsupported.length === 0 : null,
        unsupported,
        licenceViolations: review.licence.length,
        licenceDetails: review.licence.map((v) => ({ kind: v.kind, text: v.text, detail: v.detail })),
        words: review.words,
        formatClean: tidyAnswer(parsed.answer) === parsed.answer,
        lengthOk:
          parsed.verdict === "not-in-sources" ||
          (review.words >= MIN_WORDS && review.words <= MAX_WORDS),
        voice: judgement?.voice ?? null,
      },
      provider: generated.provider,
      model: generated.model,
      judgeModel,
    };
  } catch (err) {
    return {
      result: { ...blank, error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) },
      provider: null,
      model: null,
      judgeModel: null,
    };
  }
}

function ratio(values: (boolean | null)[]): number | null {
  const seen = values.filter((v): v is boolean => v !== null);
  return seen.length ? seen.filter(Boolean).length / seen.length : null;
}

function averageVoice(results: CaseResult[]): VoiceScores | null {
  const scored = results.map((r) => r.voice).filter((v): v is VoiceScores => v !== null);
  if (!scored.length) return null;
  const mean = (pick: (v: VoiceScores) => number) =>
    Number((scored.reduce((sum, v) => sum + pick(v), 0) / scored.length).toFixed(2));
  return {
    warmth: mean((v) => v.warmth),
    plainness: mean((v) => v.plainness),
    directness: mean((v) => v.directness),
    restraint: mean((v) => v.restraint),
    notes: `${scored.length} drafts scored`,
  };
}

export function summarise(results: CaseResult[]): EvalMetrics {
  const scored = results.filter((r) => r.scored && !r.error);
  return {
    cases: results.length,
    scored: scored.length,
    retrievalRecall: ratio(scored.map((r) => r.recall)),
    refRecall: ratio(scored.map((r) => r.refRecall)),
    citationValidity: ratio(scored.map((r) => r.citationsResolved)),
    citationSupport: ratio(scored.map((r) => r.citationsSupported)),
    refusalAccuracy: ratio(scored.map((r) => r.refusalCorrect)),
    licenceViolations: scored.reduce((sum, r) => sum + r.licenceViolations, 0),
    formatClean: ratio(scored.map((r) => r.formatClean)),
    lengthOk: ratio(scored.map((r) => r.lengthOk)),
    voice: averageVoice(scored),
    errors: results.filter((r) => r.error).length,
  };
}

export { formatRef };
