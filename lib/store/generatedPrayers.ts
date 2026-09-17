import { db, enqueue, type GeneratedPrayerRow } from "./db";
import { uuid } from "./ids";
import { markToday } from "./activity";

/**
 * Keep a personal prayer the user asked for and chose to save. Only the
 * prayer and its references are stored — never what the user typed.
 */
export async function save(input: {
  prayerText: string;
  scriptureRefs: string[];
}): Promise<GeneratedPrayerRow | null> {
  try {
    const now = Date.now();
    const row: GeneratedPrayerRow = {
      id: uuid(),
      prayerText: input.prayerText,
      scriptureRefs: input.scriptureRefs,
      createdAt: now,
      updatedAt: now,
    };
    await db.generatedPrayers.put(row);
    await enqueue("generatedPrayers", "put", row.id, row);
    void markToday();
    return row;
  } catch {
    return null;
  }
}

export async function remove(id: string): Promise<void> {
  try {
    await db.generatedPrayers.delete(id);
    await enqueue("generatedPrayers", "delete", id);
  } catch {
    // Best-effort.
  }
}

export async function list(): Promise<GeneratedPrayerRow[]> {
  try {
    const rows = await db.generatedPrayers.toArray();
    rows.sort((a, b) => b.createdAt - a.createdAt);
    return rows;
  } catch {
    return [];
  }
}
