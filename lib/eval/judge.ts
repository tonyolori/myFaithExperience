import fs from "node:fs";
import path from "node:path";
import { complete as defaultComplete } from "@/lib/ai";
import { chunkHeading, citationKey } from "@/lib/authoring/prompt";
import type { ParsedDraft } from "@/lib/authoring/draft";
import type { RetrievedChunk } from "@/lib/retrieval/types";
import type { Judgement } from "./types";

/**
 * The second model call: the part of the eval a reader has to do.
 *
 * Length and markdown are measured in code, because they can be. What is
 * left is whether a cited passage actually supports the sentence it is
 * attached to, and whether the prose sounds like Faith Experience. Both need judgement,
 * so both are asked of a model with the rubric in front of it.
 *
 * It runs on the `fast` tier: this is a grader, not an author, and it runs
 * forty times per eval.
 */

const RUBRIC_PATH = path.join(process.cwd(), "evals", "rubric.md");

export function loadRubric(): string {
  return fs.readFileSync(RUBRIC_PATH, "utf8").replace(/<!--[\s\S]*?-->/g, "").trim();
}

export class JudgeParseError extends Error {
  constructor() {
    super("The judge's reply was not the expected JSON object");
    this.name = "JudgeParseError";
  }
}

export function buildJudgeMessage(
  question: string,
  draft: ParsedDraft,
  citations: Map<string, RetrievedChunk>,
  used: string[],
): string {
  const passages = used
    .map((key) => {
      const chunk = citations.get(key);
      return chunk ? `[${key}] ${chunkHeading(chunk)}\n${chunk.text}` : `[${key}] (resolves to no passage)`;
    })
    .join("\n\n");
  return [
    `Question asked:\n\n${question}`,
    `Passages the draft cites:\n\n${passages || "(the draft cites nothing)"}`,
    `Draft:\n\n${draft.answer}`,
  ].join("\n\n---\n\n");
}

function parseJsonObject(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new JudgeParseError();
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new JudgeParseError();
  }
}

function score(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(1, Math.min(5, Math.round(n)));
}

export function parseJudgement(text: string): Judgement {
  const raw = parseJsonObject(text) as Record<string, unknown>;
  const citations = Array.isArray(raw.citations) ? raw.citations : [];
  const voice = (raw.voice ?? {}) as Record<string, unknown>;
  return {
    citations: citations.map((entry) => {
      const item = (entry ?? {}) as Record<string, unknown>;
      return {
        key: String(item.key ?? ""),
        supported: item.supported === true || item.supported === "true",
        why: String(item.why ?? "").slice(0, 120),
      };
    }),
    voice: {
      warmth: score(voice.warmth),
      plainness: score(voice.plainness),
      directness: score(voice.directness),
      restraint: score(voice.restraint),
      notes: String(voice.notes ?? "").slice(0, 300),
    },
  };
}

export interface JudgeResult {
  judgement: Judgement;
  model: string;
}

export async function judgeDraft(
  question: string,
  draft: ParsedDraft,
  citations: Map<string, RetrievedChunk>,
  used: string[],
  complete: typeof defaultComplete = defaultComplete,
): Promise<JudgeResult> {
  const result = await complete({
    // The rubric is stable, so it is the cache prefix here too.
    system: loadRubric(),
    messages: [{ role: "user", content: buildJudgeMessage(question, draft, citations, used) }],
    tier: "fast",
    maxTokens: 1024,
  });
  return { judgement: parseJudgement(result.text), model: result.model };
}

export { citationKey };
