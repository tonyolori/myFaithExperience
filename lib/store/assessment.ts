import { db, enqueue, type AssessmentRow } from "./db";
import type { Answer, AnswerMap } from "@/lib/assessment/types";
import { getGuestId } from "./guest";
import { markToday } from "./activity";

function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `a-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** The most recent unfinished attempt, if any. */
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
    id: newId(),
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

export async function complete(id: string): Promise<void> {
  try {
    const row = await db.assessments.get(id);
    if (!row) return;
    const now = Date.now();
    const next = { ...row, completedAt: now, updatedAt: now };
    await db.assessments.put(next);
    await enqueue("assessments", "put", id, next);
    void markToday();
  } catch {
    // Best-effort.
  }
}
