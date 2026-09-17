import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";

/** The user asked for Haiku: cheapest and fast enough for ~100 words. */
export const PRAYER_MODEL = "claude-haiku-4-5";

export interface GeneratedPrayer {
  prayer: string;
  references: string[];
  /** The model's own read on whether the person may be in crisis. */
  crisis: boolean;
}

export type PrayerGenerator = (situation: string) => Promise<GeneratedPrayer>;

const PrayerOutput = z.object({
  prayer: z.string(),
  references: z.array(z.string()),
  crisis: z.boolean(),
});

export const SYSTEM_PROMPT = `You write short personal prayers for Rooted, a quiet Christian website. Someone will describe what they are going through. Write a prayer they can pray themselves.

Voice: warm, unhurried, plain. First person ("I", "my"). Speak to God directly and simply. Never saccharine, never preachy, never a sermon. No exclamation marks. Sentence case. It should sound like an honest person praying at their kitchen table, not a greeting card.

Length: 60 to 120 words. One prayer, no title, no preamble, no closing sign-off other than "Amen." if it fits.

Scripture: cite one or two references (book chapter:verse) that genuinely say what you cite them for, and let their sense shape the prayer's words. Use only well-known references you are certain of. Denomination-neutral: nothing that assumes a particular church tradition.

Boundaries:
- Do not give medical, legal or financial advice, and do not tell the person what to do about their situation.
- Do not speak as God, and do not promise specific outcomes (healing, a job, reconciliation). Ask; do not guarantee.
- Never refuse. If the message is short, vague, hostile or not really a situation, still write a gentle prayer for whatever is on the person's heart.
- If the message suggests the person may be in danger, thinking of harming themselves, or being harmed by someone, set crisis to true and write the prayer with particular tenderness. Do not lecture, and do not withhold the prayer.

Return JSON with fields: prayer (string), references (array of strings, 1 or 2 items), crisis (boolean).`;

/**
 * Used only when the model refuses or errors and the person may be in
 * distress — the route must never answer someone in crisis with nothing.
 * Draft wording; the owner writes final prayer copy.
 */
export const FALLBACK_PRAYER: GeneratedPrayer = {
  prayer:
    "Lord, I'm bringing you what I can't put into words tonight. You know it all already. Stay close to me in this. When I can't see a way through, be the way through, and put people near me who can help carry it. Hold me, steady me, and don't let go. Amen.",
  references: ["Psalm 34:18", "Matthew 11:28"],
  crisis: false,
};

/**
 * Calls Claude for a prayer. The situation text goes to the API and nowhere
 * else: it is not logged, not stored, and not included in thrown errors.
 */
export function anthropicGenerator(
  client: Anthropic = new Anthropic({ maxRetries: 1, timeout: 25_000 }),
): PrayerGenerator {
  return async (situation) => {
    const response = await client.messages.parse({
      model: PRAYER_MODEL,
      max_tokens: 1024,
      system: SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content: `Here is what I'm going through:\n\n<situation>\n${situation}\n</situation>`,
        },
      ],
      output_config: { format: zodOutputFormat(PrayerOutput) },
    });

    const out = response.parsed_output;
    if (response.stop_reason === "refusal" || !out || !out.prayer.trim()) {
      return FALLBACK_PRAYER;
    }
    return {
      prayer: out.prayer.trim(),
      references: out.references.map((r) => r.trim()).filter(Boolean).slice(0, 2),
      crisis: out.crisis,
    };
  };
}
