/**
 * Deterministic crisis-language detection. This runs before and independent
 * of the model so that someone in distress always gets the resources card,
 * even if the model call fails. It errs on the side of showing the card.
 */
export type CrisisCategory = "self-harm" | "abuse" | "danger";

const PATTERNS: [CrisisCategory, RegExp][] = [
  [
    "self-harm",
    /\b(suicid(e|al)|kill(ing)? myself|end (my life|it all|everything)|take my (own )?life|self[- ]?harm(ing)?|hurt(ing)? myself|cut(ting)? myself|don'?t want to (live|be alive|be here|wake up)|want(ing)? to die|wish(ing)? I (was|were) dead|better off dead|no reason to (live|go on)|overdos(e|ing))\b/i,
  ],
  [
    "abuse",
    /\b((he|she|they|my (husband|wife|partner|boyfriend|girlfriend|father|mother|dad|mum|mom|son|daughter|brother|sister)) (hits?|hit|hurts?|beats?|beat|threatens?|threatened|chokes?|choked|rapes?|raped|forces?|forced|abuses?|abused) me|abusive|domestic (violence|abuse)|sexual(ly)? (abuse[ds]?|assault(ed)?)|(been|being|was|were) (abused|assaulted|raped|molested)|afraid of (him|her|them|my (husband|wife|partner|boyfriend|girlfriend|father|mother|dad|mum|mom)))\b/i,
  ],
  [
    "danger",
    /\b(in (immediate )?danger|not safe (at home|here|anymore)|(unsafe|no longer safe) (at home|here)|going to (hurt|kill) (me|us|my)|threatening to (kill|hurt)|fear(ing)? for my life|someone is going to hurt)\b/i,
  ],
];

export interface CrisisDetection {
  crisis: boolean;
  categories: CrisisCategory[];
}

export function detectCrisis(text: string): CrisisDetection {
  const categories = PATTERNS.filter(([, re]) => re.test(text)).map(([c]) => c);
  return { crisis: categories.length > 0, categories };
}
