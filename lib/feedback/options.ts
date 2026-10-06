/**
 * The fixed choices feedback offers. The slugs are stored, so they mirror the
 * check constraints in supabase/migrations/20261006120000_feedback.sql; a unit
 * test fails if the two drift apart. Labels can change freely.
 */

export const AI_KINDS = ["prayer", "answer"] as const;
export type AiKind = (typeof AI_KINDS)[number];

export const RATINGS = ["helpful", "not_helpful"] as const;
export type Rating = (typeof RATINGS)[number];

export interface Option<T extends string = string> {
  slug: T;
  label: string;
}

const shared = [
  { slug: "tone", label: "The tone felt off" },
  { slug: "harmful", label: "Something in it felt harmful or untrue" },
  { slug: "other", label: "Something else" },
] as const;

export const ISSUES = {
  prayer: [
    { slug: "reference-doesnt-fit", label: "A Scripture reference doesn't fit the prayer" },
    { slug: "reference-wrong", label: "A reference looks wrong or made up" },
    { slug: "missed-situation", label: "It didn't fit what I wrote" },
    ...shared,
  ],
  answer: [
    { slug: "citation-unsupported", label: "A source doesn't say what the answer claims" },
    { slug: "misquote", label: "It misquotes a source" },
    { slug: "didnt-answer", label: "It didn't answer the question" },
    ...shared,
  ],
} as const satisfies Record<AiKind, readonly Option[]>;

export const ALL_ISSUES: readonly string[] = [
  ...new Set(Object.values(ISSUES).flatMap((list) => list.map((o) => o.slug))),
];

export const CATEGORIES = [
  { slug: "problem", label: "Something isn't working" },
  { slug: "idea", label: "An idea or request" },
  { slug: "content", label: "Wording or content" },
  { slug: "other", label: "Something else" },
] as const;
export type Category = (typeof CATEGORIES)[number]["slug"];

/** What to call each kind of AI content in the UI. */
export const AI_NOUN: Record<AiKind, string> = {
  prayer: "prayer",
  answer: "answer",
};

export const LIMITS = {
  message: 2000,
  request: 1000,
  response: 4000,
  references: 10,
  reference: 60,
  contentRef: 200,
  page: 200,
} as const;
