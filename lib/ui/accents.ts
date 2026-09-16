export type Accent = "sage" | "lavender" | "sand" | "amber";

/** Card cycle order from the Prayers design: sage → lavender → sand → amber. */
export const ACCENT_CYCLE: Accent[] = ["sage", "lavender", "sand", "amber"];

export interface AccentClasses {
  /** Fill background (backgrounds only — never for text). */
  bg: string;
  /** Matching text colour. */
  ink: string;
  /** Selected-pill fill. */
  sel: string;
  /** Border colour when selected. */
  border: string;
}

export const ACCENTS: Record<Accent, AccentClasses> = {
  sage: {
    bg: "bg-sage",
    ink: "text-sage-ink",
    sel: "bg-sage-sel",
    border: "border-sage-ink",
  },
  lavender: {
    bg: "bg-lavender",
    ink: "text-lavender-ink",
    sel: "bg-lavender-sel",
    border: "border-lavender-ink",
  },
  sand: {
    bg: "bg-sand",
    ink: "text-sand-ink",
    sel: "bg-sand-sel",
    border: "border-sand-ink",
  },
  amber: {
    bg: "bg-amber",
    ink: "text-amber-ink",
    sel: "bg-amber-sel",
    border: "border-amber-ink",
  },
};

export function accentAt(i: number): Accent {
  return ACCENT_CYCLE[i % ACCENT_CYCLE.length];
}

/** Bar/level-pill accent for a 0–100 score, per the sample results card. */
export function accentForScore(score: number): Accent {
  if (score < 45) return "sand";
  if (score < 65) return "amber";
  return "sage";
}
