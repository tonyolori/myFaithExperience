import { AREA_ORDER, QUESTIONS } from "./questions";
import type { AnswerMap, AreaId, Level, Question, ScoreResult } from "./types";

/** Scale answers map to 0, 25, 50, 75, 100 in option order. */
const SCALE_STEP = 25;

export function levelFor(score: number): Level {
  if (score < 25) return "Needs attention";
  if (score < 45) return "Beginner";
  if (score < 65) return "Developing";
  if (score < 80) return "Growing";
  return "Strong";
}

function scoredValue(q: Question, answer: number): number {
  if (q.type === "scale") return answer * SCALE_STEP;
  return q.options[answer]?.value ?? 0;
}

function breadthValue(q: Question, selected: number[]): number {
  const positives = q.options.filter((o) => o.kind === "positive").length;
  const chosen = selected.filter(
    (i) => q.options[i]?.kind === "positive",
  ).length;
  return positives === 0 ? 0 : (chosen / positives) * 100;
}

function asArray(answer: number | number[] | undefined): number[] {
  if (answer === undefined) return [];
  return Array.isArray(answer) ? answer : [answer];
}

/**
 * Pure scoring for assessment v1. `answers` is keyed by question index
 * (0-based); scale/statement answers are option indices, multi answers are
 * arrays of option indices. Unanswered contributing questions are excluded
 * from their area mean.
 */
export function scoreAssessment(answers: AnswerMap): ScoreResult {
  const perArea: Record<AreaId, number[]> = {
    bible: [],
    prayer: [],
    salvation: [],
    discipline: [],
    faith: [],
  };
  const tags: string[] = [];
  let doubtFrequency: number | null = null;

  QUESTIONS.forEach((q, idx) => {
    const answer = answers[idx];
    if (answer === undefined) return;

    switch (q.role) {
      case "scored":
        perArea[q.area].push(scoredValue(q, answer as number));
        break;
      case "breadth": {
        const selected = asArray(answer);
        perArea[q.area].push(breadthValue(q, selected));
        for (const i of selected) {
          const tag = q.options[i]?.tag;
          if (tag) tags.push(tag);
        }
        break;
      }
      case "tags":
        for (const i of asArray(answer)) {
          const tag = q.options[i]?.tag;
          if (tag) tags.push(tag);
        }
        break;
      case "context":
        doubtFrequency = answer as number;
        break;
    }
  });

  const areaScores = Object.fromEntries(
    AREA_ORDER.map((area) => {
      const values = perArea[area];
      const mean =
        values.length === 0
          ? 0
          : values.reduce((a, b) => a + b, 0) / values.length;
      return [area, mean];
    }),
  ) as Record<AreaId, number>;

  const areaLevels = Object.fromEntries(
    AREA_ORDER.map((area) => [area, levelFor(areaScores[area])]),
  ) as Record<AreaId, Level>;

  const overall =
    AREA_ORDER.reduce((sum, area) => sum + areaScores[area], 0) /
    AREA_ORDER.length;

  // Two lowest areas; ties broken by fixed area order (stable sort keeps it).
  const focusAreas = [...AREA_ORDER]
    .sort((a, b) => areaScores[a] - areaScores[b])
    .slice(0, 2) as [AreaId, AreaId];

  return {
    areaScores,
    areaLevels,
    overall,
    level: levelFor(overall),
    focusAreas,
    tags,
    doubtFrequency,
  };
}
