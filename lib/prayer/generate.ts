import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { complete as defaultComplete, type CompleteArgs, type CompleteResult } from "@/lib/ai";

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
 * its HTML comments. It carries the Rooted voice, the form rules and three
 * worked examples; edit it there, not here.
 */
export function loadSystemPrompt(): string {
  return fs.readFileSync(PROMPT_PATH, "utf8").replace(/<!--[\s\S]*?-->/g, "").trim();
}

export const SYSTEM_PROMPT = loadSystemPrompt();

/**
 * Used only when the model answers with nothing and the person may be in
 * distress — the route must never answer someone in crisis with nothing.
 * Draft wording; the owner writes final prayer copy.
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
export function parsePrayer(text: string): GeneratedPrayer {
  const trimmed = text.trim();
  if (!trimmed) return FALLBACK_PRAYER;
  const parsed = PrayerOutput.safeParse(parseJsonObject(trimmed));
  if (!parsed.success) throw new PrayerParseError();
  const prayer = tidyPrayer(parsed.data.prayer);
  if (!prayer) return FALLBACK_PRAYER;
  return {
    prayer,
    references: parsed.data.references.map((r) => r.trim()).filter(Boolean).slice(0, 2),
    crisis: parsed.data.crisis,
  };
}

export type Complete = (args: CompleteArgs) => Promise<CompleteResult>;

/**
 * Asks the configured provider for a prayer. The situation text goes to the
 * model and nowhere else: it is not logged, not stored, and not part of any
 * thrown error.
 */
export function aiGenerator(complete: Complete = defaultComplete): PrayerGenerator {
  return async (situation) => {
    const result = await complete({
      // Prompt caching: every adapter sends `system` first, so it must stay
      // byte-stable across requests (no dates, no per-user content). The
      // person's text is the only variable part and it comes last. Keep it so.
      system: SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content: `Here is what I'm going through:\n\n<situation>\n${situation}\n</situation>`,
        },
      ],
      tier: "fast",
      maxTokens: 1024,
    });
    return parsePrayer(result.text);
  };
}
