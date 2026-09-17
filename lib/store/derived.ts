import { scoreAssessment } from "@/lib/assessment/score";
import type {
  AnswerMap,
  AreaId,
  Level,
  ScoreResult,
} from "@/lib/assessment/types";
import type { AssessmentRow } from "./db";

/** The derived-result fields stored on a completed assessment row. */
export interface DerivedResults {
  scores: Record<AreaId, number>;
  levels: Record<AreaId, Level>;
  overall: number;
  overallLevel: Level;
  focusAreas: AreaId[];
  tags: string[];
  doubtFrequency: number | null;
}

/**
 * Compute the derived results for a set of answers. These are what sync by
 * default; the raw `answers` never leave the browser without consent.
 */
export function deriveResults(answers: AnswerMap): DerivedResults {
  const r = scoreAssessment(answers);
  return {
    scores: r.areaScores,
    levels: r.areaLevels,
    overall: r.overall,
    overallLevel: r.level,
    focusAreas: r.focusAreas,
    tags: r.tags,
    doubtFrequency: r.doubtFrequency,
  };
}

function hasDerived(row: AssessmentRow): row is AssessmentRow & DerivedResults {
  return Boolean(
    row.scores &&
      row.levels &&
      typeof row.overall === "number" &&
      row.overallLevel &&
      row.focusAreas &&
      row.focusAreas.length === 2 &&
      row.tags,
  );
}

/**
 * The ScoreResult to render for a row. Prefers the stored derived fields —
 * after a pull from another device they may be all this browser has, since
 * `answers` only travel with consent — and falls back to scoring the answers.
 */
export function resultFromRow(row: AssessmentRow): ScoreResult {
  if (hasDerived(row)) {
    return {
      areaScores: row.scores,
      areaLevels: row.levels,
      overall: row.overall,
      level: row.overallLevel,
      focusAreas: row.focusAreas as ScoreResult["focusAreas"],
      tags: row.tags,
      doubtFrequency: row.doubtFrequency ?? null,
    };
  }
  return scoreAssessment(row.answers ?? {});
}

/** Whether a row carries any raw answers (vs. derived results only). */
export function hasAnswers(row: Pick<AssessmentRow, "answers">): boolean {
  return Boolean(row.answers) && Object.keys(row.answers).length > 0;
}
