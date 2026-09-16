export type AreaId = "bible" | "prayer" | "salvation" | "discipline" | "faith";

export type QuestionType = "scale" | "statement" | "multi";

export type QuestionRole = "scored" | "breadth" | "tags" | "context";

export type Level =
  | "Needs attention"
  | "Beginner"
  | "Developing"
  | "Growing"
  | "Strong";

export interface QuestionOption {
  label: string;
  /** Explicit score for statement questions. */
  value?: number;
  /** For breadth questions: whether the option counts toward the score. */
  kind?: "positive" | "negative";
  /** Struggle tag emitted when this option is selected. */
  tag?: string;
}

export interface Question {
  id: string;
  area: AreaId;
  type: QuestionType;
  role: QuestionRole;
  text: string;
  caption?: string;
  options: QuestionOption[];
}

export interface Area {
  id: AreaId;
  ribbon: string;
  label: string;
}

export interface AssessmentContent {
  version: number;
  areas: Area[];
  questions: Question[];
}

/** Answer per question index: option index, or option indices for multi. */
export type Answer = number | number[];
export type AnswerMap = Record<number, Answer>;

export interface ScoreResult {
  /** 0–100 per area. */
  areaScores: Record<AreaId, number>;
  areaLevels: Record<AreaId, Level>;
  /** Mean of the five area scores, 0–100. */
  overall: number;
  level: Level;
  /** The two lowest areas, ties broken by fixed area order. */
  focusAreas: [AreaId, AreaId];
  /** Struggle tags emitted by tag and breadth questions. */
  tags: string[];
  /** Q21 answer, 0–4, or null if unanswered. */
  doubtFrequency: number | null;
}
