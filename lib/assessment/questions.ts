import content from "@/content/assessment/v1.json";
import type { AssessmentContent, Area, AreaId, Question } from "./types";

const data = content as AssessmentContent;

export const AREAS: Area[] = data.areas;
export const AREA_ORDER: AreaId[] = data.areas.map((a) => a.id);
export const QUESTIONS: Question[] = data.questions;
export const QUESTION_COUNT = data.questions.length;

export const AREA_LABELS: Record<AreaId, string> = Object.fromEntries(
  data.areas.map((a) => [a.id, a.label]),
) as Record<AreaId, string>;

export function areaLabel(id: AreaId): string {
  return AREA_LABELS[id];
}
