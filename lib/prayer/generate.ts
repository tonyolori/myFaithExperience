import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { complete as defaultComplete, type CompleteArgs, type CompleteResult } from "@/lib/ai";
import {
  formatPassages,
  groundedReferences,
  searchScripture,
} from "@/lib/retrieval/scripture";
import type { ScripturePassage } from "@/lib/retrieval/types";
import { errorName, safeError } from "@/lib/server/safeLog";
import { detectCrisis } from "./crisis";

export interface GeneratedPrayer {
  prayer: string;
  references: string[];
  /** The model's own read on whether the person may be in crisis. */
  crisis: boolean;
}

export type PrayerGenerator = (situation: string) => Promise<GeneratedPrayer>;

const PROMPT_PATH = path.join(process.cwd(), "content", "voice", "system-prompt.md");

/**
 * content/voice/system-prompt.md is the system prompt, sent as is apart from
 * its HTML comments. It carries the Faith Experience voice, the form rules and three
 * worked examples; edit it there, not here.
 */
export function loadSystemPrompt(): string {
  return fs.readFileSync(PROMPT_PATH, "utf8").replace(/<!--[\s\S]*?-->/g, "").trim();
}

export const SYSTEM_PROMPT = loadSystemPrompt();

/** Passages the model may cite. 3–5 is what the prompt is written for. */
export const SCRIPTURE_LIMIT = 5;

/**
 * Used only when the model answers with nothing and the person may be in
 * distress — the route must never answer someone in crisis with nothing.
 * Draft wording; the owner writes final prayer copy. Its two references are
 * checked by hand rather than retrieved, because this text is ours.
 */
export const FALLBACK_PRAYER: GeneratedPrayer = {
  prayer:
    "Lord, I'm bringing you what I can't put into words tonight. You know it all already. Stay close to me in this. When I can't see a way through, be the way through, and put people near me who can help carry it. Hold me, steady me, and don't let go. Amen.",
  references: ["Psalm 34:18", "Matthew 11:28"],
  crisis: false,
};

/** The reply was not the JSON object the prompt asks for. Its message is fixed text. */
export class PrayerParseError extends Error {
  constructor() {
    super("The model's reply was not the expected JSON object");
    this.name = "PrayerParseError";
  }
}

const PrayerOutput = z.object({
  prayer: z.string(),
  references: z.array(z.string()).catch([]),
  crisis: z
    .union([z.boolean(), z.enum(["true", "false"]).transform((v) => v === "true")])
    .catch(false),
});

/**
 * Removes the markdown a chattier model reaches for (headings, bullets,
 * numbering, bold) without touching the words, and squares up whitespace.
 * The prompt forbids all of it, but the prayer must read cleanly regardless.
 */
export function tidyPrayer(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/^\s*(?:#{1,6}\s+|[-*•]\s+|\d+[.)]\s+)/, "").trim())
    .join("\n")
    .replace(/\*\*|__|(?<!\w)[*_](?=\w)|(?<=\w)[*_](?!\w)/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function parseJsonObject(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new PrayerParseError();
  const slice = text.slice(start, end + 1);
  try {
    return JSON.parse(slice);
  } catch {
    // Second try: raw line breaks inside the prayer string are the usual fault.
    try {
      return JSON.parse(slice.replace(/\s*\n\s*/g, " "));
    } catch {
      throw new PrayerParseError();
    }
  }
}

/**
 * Turns the model's text into a GeneratedPrayer. Empty text (a refusal, or
 * DeepSeek's occasional empty completion) becomes the fallback prayer; text
 * that isn't the requested JSON throws a PrayerParseError, whose message
 * never contains the text.
 */
export function parsePrayer(text: string, offered?: ScripturePassage[]): GeneratedPrayer {
  const trimmed = text.trim();
  if (!trimmed) return FALLBACK_PRAYER;
  const parsed = PrayerOutput.safeParse(parseJsonObject(trimmed));
  if (!parsed.success) throw new PrayerParseError();
  const prayer = tidyPrayer(parsed.data.prayer);
  if (!prayer) return FALLBACK_PRAYER;
  const cited = parsed.data.references.map((r) => r.trim()).filter(Boolean);
  // When passages were retrieved, they are the whole permitted set. A
  // reference outside them is dropped here rather than trusted to the prompt:
  // this is the check that stops a beautiful prayer citing a verse that does
  // not exist. `offered` is undefined only where nothing was retrieved to
  // check against, which is the tests and callers that did not retrieve.
  const references = offered === undefined ? cited : groundedReferences(cited, offered);
  return {
    prayer,
    references: references.slice(0, 2),
    crisis: parsed.data.crisis,
  };
}

export type Complete = (args: CompleteArgs) => Promise<CompleteResult>;

/** Scripture for one situation. Returns [] rather than failing the prayer. */
export type ScriptureRetriever = (situation: string) => Promise<ScripturePassage[]>;

/**
 * The default retriever. Retrieval is an improvement to the prayer, not a
 * precondition for one: if the corpus is unreachable the route still answers,
 * with no references rather than invented ones. The log line records that it
 * happened and the error's name — never the situation, never the query.
 */
export function scriptureRetriever(
  search: typeof searchScripture = searchScripture,
): ScriptureRetriever {
  return async (situation) => {
    try {
      // Crisis language gets the safety passages and nothing else: a verse
      // about forgiving each other is the wrong thing to offer someone who is
      // being hurt at home.
      return await search(situation, { limit: SCRIPTURE_LIMIT, crisis: detectCrisis(situation).crisis });
    } catch (err) {
      safeError({
        route: "/api/prayer",
        event: "scripture_search_failed",
        step: "retrieve",
        errorName: errorName(err),
      });
      return [];
    }
  };
}

/** The passages block, or the instruction to cite nothing when there are none. */
export function passagesMessage(passages: ScripturePassage[]): string {
  if (!passages.length) {
    return "No passages were found for this situation, so cite none: return an empty references list.";
  }
  return `These are the only passages you may cite:\n\n<passages>\n${formatPassages(passages)}\n</passages>`;
}

/**
 * Asks the configured provider for a prayer. The situation text goes to the
 * model and nowhere else: it is not logged, not stored, and not part of any
 * thrown error. Scripture is retrieved first so that what the prayer cites is
 * a passage that exists and says what it is cited for.
 */
export function aiGenerator(
  complete: Complete = defaultComplete,
  retrieve: ScriptureRetriever = scriptureRetriever(),
): PrayerGenerator {
  return async (situation) => {
    const passages = await retrieve(situation);
    const result = await complete({
      // Prompt caching: every adapter sends `system` first, so it must stay
      // byte-stable across requests (no dates, no per-user content). The
      // passages and the person's text are the variable part and they come
      // last, the person's text last of all. Keep it so.
      system: SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content: `${passagesMessage(passages)}\n\nHere is what I'm going through:\n\n<situation>\n${situation}\n</situation>`,
        },
      ],
      tier: "fast",
      maxTokens: 1024,
    });
    return parsePrayer(result.text, passages);
  };
}
