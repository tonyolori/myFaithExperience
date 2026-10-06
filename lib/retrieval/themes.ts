import { z } from "zod";
import themesJson from "@/content/scripture/themes.json";
import { type ScriptureRef, formatRef, parseReferences } from "./references";

/**
 * From a situation to scripture, without a search engine.
 *
 * Full-text search over the Bible matches words, and the words of a situation
 * are not the words of the passage that meets it: "grief comes in waves"
 * brought back genealogies (every "died") and Exodus's wave offering, and a
 * job interview brought back the book of Job. So the prayer route no longer
 * searches. It recognises a small set of common situations from the words
 * someone uses and offers passages chosen for each one, which are then looked
 * up in the corpus exactly, the same way a reference typed by hand is.
 *
 * The choices are content, not code: content/scripture/themes.json. Every
 * citation is still a passage that was retrieved from the corpus and put in
 * front of the model; the map only decides which passages to retrieve.
 */

const ReferenceSchema = z.string().refine(
  (value) => {
    const refs = parseReferences(value, 2);
    return refs.length === 1 && refs[0].verseStart !== null && formatRef(refs[0]) === value;
  },
  { message: 'must be one reference with verses, written the way the site writes it, e.g. "Psalm 34:18" or "Philippians 4:6-7"' },
);

const ThemeSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    label: z.string().min(1),
    notes: z.string().optional(),
    triggers: z.array(z.string().regex(/^[a-z0-9* ]+$/, "triggers are lower-case words, spaces and * only")),
    references: z.array(ReferenceSchema).min(1).max(6),
  })
  .strict();

export const ThemeMapSchema = z
  .object({
    notes: z.string().optional(),
    themes: z.array(ThemeSchema).min(1),
    crisis: ThemeSchema,
    fallback: ThemeSchema,
  })
  .strict();

export type ScriptureTheme = z.infer<typeof ThemeSchema>;
export type ThemeMap = z.infer<typeof ThemeMapSchema>;

/** Validated at load: a typo in the map fails the build and the tests, not a prayer. */
export const THEME_MAP: ThemeMap = ThemeMapSchema.parse(themesJson);

/** Lower case, apostrophes dropped, so "can't", "can’t" and "cant" are one word. */
function normalise(text: string): string {
  return text.toLowerCase().replace(/['’‘`]/g, "");
}

function triggerPattern(trigger: string): RegExp {
  const words = trigger.trim().split(/\s+/).map((word) =>
    word.endsWith("*")
      ? `${word.slice(0, -1).replace(/[^a-z0-9]/g, "")}[a-z]*`
      : word.replace(/[^a-z0-9]/g, ""),
  );
  return new RegExp(`\\b${words.join("\\s+")}\\b`);
}

const patterns = new Map<string, RegExp>();
function compiled(trigger: string): RegExp {
  let pattern = patterns.get(trigger);
  if (!pattern) {
    pattern = triggerPattern(trigger);
    patterns.set(trigger, pattern);
  }
  return pattern;
}

export interface ThemeMatch {
  theme: ScriptureTheme;
  /** Which triggers fired. More distinct triggers means a stronger match. */
  triggers: string[];
}

export function matchThemes(text: string, themes: ScriptureTheme[]): ThemeMatch[] {
  const haystack = normalise(text);
  return themes
    .map((theme) => ({ theme, triggers: theme.triggers.filter((t) => compiled(t).test(haystack)) }))
    .filter((match) => match.triggers.length > 0)
    .sort((a, b) => b.triggers.length - a.triggers.length);
}

export interface ScripturePlan {
  /** References the person typed. Always first. */
  explicit: ScriptureRef[];
  /** The situations recognised, strongest first. */
  themes: string[];
  /** Why these passages: what the plan was built from. */
  basis: "crisis" | "themes" | "explicit" | "fallback";
  /** What will be looked up, in the order it should be offered. */
  refs: ScriptureRef[];
}

export interface PlanOptions {
  /** The route's own crisis detection. When true, only the safety passages are offered. */
  crisis?: boolean;
  map?: ThemeMap;
  /** References to look up. A reference can span two chunks, and the lookup returns at most ten. */
  maxRefs?: number;
  /** How many situations may contribute. */
  maxThemes?: number;
}

/**
 * The passages to offer for a piece of text, decided without touching the
 * database: explicit references first, then the passages of the one or two
 * situations it most clearly describes, taken in turn from each. Crisis
 * language replaces every situation with the safety passages. With nothing
 * recognised, the gentle default set.
 */
export function planScripture(text: string, options: PlanOptions = {}): ScripturePlan {
  const map = options.map ?? THEME_MAP;
  const maxRefs = options.maxRefs ?? 5;
  const explicit = parseReferences(text, maxRefs);

  let chosen: ScriptureTheme[];
  let basis: ScripturePlan["basis"];
  const crisisTriggered = matchThemes(text, [map.crisis]).length > 0;
  if (options.crisis || crisisTriggered) {
    chosen = [map.crisis];
    basis = "crisis";
  } else {
    chosen = matchThemes(text, map.themes).slice(0, options.maxThemes ?? 2).map((m) => m.theme);
    basis = chosen.length ? "themes" : explicit.length ? "explicit" : "fallback";
    if (!chosen.length && !explicit.length) chosen = [map.fallback];
  }

  const refs: ScriptureRef[] = [];
  const seen = new Set<string>();
  const add = (ref: ScriptureRef) => {
    const key = formatRef(ref);
    if (seen.has(key) || refs.length >= maxRefs) return;
    seen.add(key);
    refs.push(ref);
  };
  explicit.forEach(add);
  // Round robin, so two situations each get a say instead of the first one
  // filling every slot.
  const queues = chosen.map((theme) => theme.references.map((r) => parseReferences(r, 1)[0]));
  for (let i = 0; refs.length < maxRefs && queues.some((q) => i < q.length); i++) {
    for (const queue of queues) if (queue[i]) add(queue[i]);
  }

  return { explicit, themes: chosen.map((theme) => theme.id), basis, refs };
}
