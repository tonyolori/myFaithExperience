import { db, enqueue, type AssessmentRow } from "./db";
import type { Answer, AnswerMap } from "@/lib/assessment/types";
import { deriveResults } from "./derived";
import { getGuestId } from "./guest";
import { uuid } from "./ids";
import { markToday } from "./activity";

/**
 * The most recent unfinished attempt, if any. (Attempts from another device
 * only arrive here with their answers — see pullAll — so anything in this
 * table is resumable.)
 */
export async function inProgress(): Promise<AssessmentRow | null> {
  try {
    const rows = await db.assessments
      .filter((a) => a.completedAt === null)
      .toArray();
    rows.sort((a, b) => b.updatedAt - a.updatedAt);
    return rows[0] ?? null;
  } catch {
    return null;
  }
}

/** The most recent completed attempt, if any. */
export async function latest(): Promise<AssessmentRow | null> {
  try {
    const rows = await db.assessments
      .filter((a) => a.completedAt !== null)
      .toArray();
    rows.sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));
    return rows[0] ?? null;
  } catch {
    return null;
  }
}

/** Resume the unfinished attempt or start a fresh one. */
export async function start(): Promise<AssessmentRow> {
  await getGuestId();
  const existing = await inProgress();
  if (existing) return existing;
  const now = Date.now();
  const row: AssessmentRow = {
    id: uuid(),
    version: 1,
    startedAt: now,
    updatedAt: now,
    completedAt: null,
    idx: 0,
    answers: {},
  };
  try {
    await db.assessments.put(row);
    await enqueue("assessments", "put", row.id, row);
  } catch {
    // Storage unavailable: the in-memory row still drives the UI.
  }
  return row;
}

/** Persist one answer (or clear it when `value` is undefined). */
export async function answer(
  id: string,
  questionIdx: number,
  value: Answer | undefined,
): Promise<void> {
  try {
    const row = await db.assessments.get(id);
    if (!row) return;
    const answers: AnswerMap = { ...row.answers };
    if (value === undefined) delete answers[questionIdx];
    else answers[questionIdx] = value;
    const next = { ...row, answers, updatedAt: Date.now() };
    await db.assessments.put(next);
    await enqueue("assessments", "put", id, next);
    void markToday();
  } catch {
    // Optimistic UI already applied; nothing else to do.
  }
}

/** Persist the current question index, for resume. */
export async function goto(id: string, idx: number): Promise<void> {
  try {
    const row = await db.assessments.get(id);
    if (!row) return;
    const next = { ...row, idx, updatedAt: Date.now() };
    await db.assessments.put(next);
    await enqueue("assessments", "put", id, next);
  } catch {
    // Best-effort.
  }
}

/**
 * Mark the attempt complete and store its derived results (scores, levels,
 * focus areas, tags). The derived fields are what sync by default.
 */
export async function complete(id: string): Promise<void> {
  try {
    const row = await db.assessments.get(id);
    if (!row) return;
    const now = Date.now();
    const next: AssessmentRow = {
      ...row,
      ...deriveResults(row.answers),
      completedAt: now,
      updatedAt: now,
    };
    await db.assessments.put(next);
    await enqueue("assessments", "put", id, next);
    void markToday();
  } catch {
    // Best-effort.
  }
}
