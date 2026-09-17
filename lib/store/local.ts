import { db, SYNC_TABLES } from "./db";
import { resetGuestCache } from "./guest";

/**
 * Wipe every local table — used after account deletion and on sign-out, so
 * a shared device never carries one person's data into another's account.
 */
export async function wipeLocal(): Promise<void> {
  try {
    await db.transaction(
      "rw",
      [db.kv, db.outbox, ...SYNC_TABLES.map((t) => db.table(t))],
      async () => {
        await db.kv.clear();
        await db.outbox.clear();
        for (const t of SYNC_TABLES) await db.table(t).clear();
      },
    );
  } catch {
    // If storage is unavailable there is nothing to wipe.
  } finally {
    resetGuestCache();
  }
}

/** Whether this browser holds anything worth syncing yet. */
export async function hasLocalData(): Promise<boolean> {
  try {
    const [done, bookmarks, books, prayers] = await Promise.all([
      db.assessments.filter((a) => a.completedAt !== null).count(),
      db.bookmarks.count(),
      db.books.count(),
      db.generatedPrayers.count(),
    ]);
    return done + bookmarks + books + prayers > 0;
  } catch {
    return false;
  }
}
