import raw from "@/content/results/copy.json";
import type { AreaId } from "@/lib/assessment/types";
import type { Accent } from "@/lib/ui/accents";

interface FocusCopy {
  icon: string;
  accent: Accent;
  body: string;
  cta: string;
  byTag?: Record<string, string>;
}

interface ResultsCopy {
  focus: Record<AreaId, FocusCopy>;
  doubtNotes: string[];
  tagTopics: Record<string, string[]>;
  areaTopics: Record<AreaId, string[]>;
}

const copy = raw as unknown as ResultsCopy;

export const FOCUS_CTA_HREF: Record<AreaId, string> = {
  bible: "/resources",
  prayer: "/journey",
  salvation: "/resources",
  discipline: "/resources",
  faith: "/ask",
};

/** Focus-card copy for an area, preferring a matching struggle-tag line. */
export function focusCopy(area: AreaId, tags: string[]): FocusCopy {
  const base = copy.focus[area];
  const byTag = base.byTag ?? {};
  const match = tags.find((t) => byTag[t]);
  return match ? { ...base, body: byTag[match] } : base;
}

export function doubtNote(doubtFrequency: number | null): string | null {
  if (doubtFrequency === null) return null;
  return copy.doubtNotes[doubtFrequency] ?? null;
}

/**
 * Topic slugs to recommend prayers for, from struggle tags first and then
 * the focus areas, in priority order and deduplicated.
 */
export function recommendedTopics(
  tags: string[],
  focusAreas: AreaId[],
): string[] {
  const out: string[] = [];
  const push = (slugs: string[] | undefined) => {
    for (const s of slugs ?? []) if (!out.includes(s)) out.push(s);
  };
  for (const tag of tags) push(copy.tagTopics[tag]);
  for (const area of focusAreas) push(copy.areaTopics[area]);
  return out;
}
