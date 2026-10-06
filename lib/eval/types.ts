import { z } from "zod";

/**
 * The golden set: the questions the pipeline is measured against, and what a
 * right answer has to do with each one.
 */
export const GoldenCaseSchema = z
  .object({
    id: z.string().min(1),
    question: z.string().min(1),
    /** `should-decline` means the corpus holds no answer and saying so is correct. */
    expect: z.enum(["answerable", "should-decline"]),
    /** Source slugs a right answer has to reach. Empty for should-decline. */
    sources: z.array(z.string()).default([]),
    /** Where one particular passage is the answer: "Philippians 4:6-7". */
    ref: z.string().nullable().default(null),
    note: z.string().nullable().default(null),
  })
  .strict();

export const GoldenSetSchema = z
  .object({
    version: z.number().int().positive(),
    notes: z.string().optional(),
    cases: z.array(GoldenCaseSchema).min(1),
  })
  .strict()
  .superRefine((set, ctx) => {
    const seen = new Set<string>();
    for (const item of set.cases) {
      if (seen.has(item.id)) ctx.addIssue({ code: "custom", message: `duplicate case id: ${item.id}` });
      seen.add(item.id);
      if (item.expect === "should-decline" && item.sources.length) {
        ctx.addIssue({ code: "custom", message: `${item.id} should decline but names sources` });
      }
      if (item.expect === "answerable" && !item.sources.length) {
        ctx.addIssue({ code: "custom", message: `${item.id} is answerable but names no source to reach` });
      }
    }
  });

export type GoldenCase = z.infer<typeof GoldenCaseSchema>;
export type GoldenSet = z.infer<typeof GoldenSetSchema>;

export interface CitationJudgement {
  key: string;
  supported: boolean;
  why: string;
}

export interface VoiceScores {
  warmth: number;
  plainness: number;
  directness: number;
  restraint: number;
  notes: string;
}

export interface Judgement {
  citations: CitationJudgement[];
  voice: VoiceScores;
}

export interface CaseResult {
  id: string;
  question: string;
  expect: GoldenCase["expect"];
  /** false when the expected sources are not in the corpus: not a failure, a gap. */
  scored: boolean;
  skippedReason: string | null;
  retrieved: number;
  /** Was a chunk from an expected source in the top N? */
  recall: boolean | null;
  /** Was the expected passage itself retrieved? */
  refRecall: boolean | null;
  verdict: "answered" | "not-in-sources" | null;
  refusalCorrect: boolean | null;
  citationsResolved: boolean | null;
  citationsSupported: boolean | null;
  unsupported: CitationJudgement[];
  licenceViolations: number;
  /** What each violation was, so a failing run can be diagnosed from the file. */
  licenceDetails: { kind: string; text: string; detail: string }[];
  words: number;
  formatClean: boolean;
  lengthOk: boolean;
  voice: VoiceScores | null;
  error: string | null;
}

export interface EvalRun {
  startedAt: string;
  finishedAt: string;
  provider: string;
  /** The concrete model that answered, as the vendor reported it. */
  model: string;
  judgeModel: string | null;
  embedModel: string;
  goldenSetVersion: number;
  cases: CaseResult[];
  metrics: EvalMetrics;
}

export interface EvalMetrics {
  cases: number;
  scored: number;
  /** Fraction of answerable cases whose expected source was retrieved. */
  retrievalRecall: number | null;
  refRecall: number | null;
  /** Fraction of drafts where every citation resolves to a retrieved chunk. */
  citationValidity: number | null;
  /** Fraction where a judge agreed every citation supports its claim. */
  citationSupport: number | null;
  refusalAccuracy: number | null;
  licenceViolations: number;
  formatClean: number | null;
  lengthOk: number | null;
  voice: VoiceScores | null;
  errors: number;
}
