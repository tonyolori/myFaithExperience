import { db, enqueue, type BookmarkRow } from "./db";
import { markToday } from "./activity";

/** Toggle a prayer bookmark. Returns the new saved state. */
export async function toggle(slug: string): Promise<boolean> {
  try {
    const existing = await db.bookmarks.get(slug);
    if (existing) {
      await db.bookmarks.delete(slug);
      await enqueue("bookmarks", "delete", slug);
      return false;
    }
    const now = Date.now();
    const row: BookmarkRow = { slug, createdAt: now, updatedAt: now };
    await db.bookmarks.put(row);
    await enqueue("bookmarks", "put", slug, row);
    void markToday();
    return true;
  } catch {
    return false;
  }
}

export async function list(): Promise<BookmarkRow[]> {
  try {
    const rows = await db.bookmarks.toArray();
    rows.sort((a, b) => b.createdAt - a.createdAt);
    return rows;
  } catch {
    return [];
  }
}
