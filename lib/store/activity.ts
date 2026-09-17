import { db, enqueue } from "./db";

/** Local calendar day as YYYY-MM-DD. */
export function dayKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Record that the user showed up today. Fired on any meaningful action:
 * answering a question, opening a prayer, marking a chapter. Idempotent.
 */
export async function markToday(): Promise<void> {
  try {
    const day = dayKey();
    const existing = await db.activity.get(day);
    if (existing) return;
    const now = Date.now();
    const row = { day, createdAt: now, updatedAt: now };
    await db.activity.put(row);
    await enqueue("activity", "put", day, row);
  } catch {
    // Best-effort.
  }
}

export interface WeekDay {
  /** Monday-first weekday name. */
  day: string;
  key: string;
  active: boolean;
  isToday: boolean;
}

const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

/** The current Monday-first week with each day's activity flag. */
export async function thisWeek(now: Date = new Date()): Promise<WeekDay[]> {
  let active = new Set<string>();
  try {
    const rows = await db.activity.toArray();
    active = new Set(rows.map((r) => r.day));
  } catch {
    // Render an empty week when storage is unavailable.
  }
  const monday = new Date(now);
  const offset = (now.getDay() + 6) % 7; // 0 = Monday
  monday.setDate(now.getDate() - offset);
  return WEEKDAYS.map((day, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const key = dayKey(d);
    return { day, key, active: active.has(key), isToday: i === offset };
  });
}
