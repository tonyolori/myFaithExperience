import { db, enqueue, type BookRow } from "./db";
import { markToday } from "./activity";

export interface BookInput {
  slug: string;
  title: string;
  author: string;
}

export async function save(book: BookInput): Promise<void> {
  try {
    const now = Date.now();
    const row: BookRow = {
      ...book,
      savedAt: now,
      updatedAt: now,
      done: false,
      progress: 0,
    };
    await db.books.put(row);
    await enqueue("books", "put", book.slug, row);
    void markToday();
  } catch {
    // Best-effort.
  }
}

export async function toggleDone(slug: string): Promise<void> {
  try {
    const row = await db.books.get(slug);
    if (!row) return;
    const next = { ...row, done: !row.done, updatedAt: Date.now() };
    await db.books.put(next);
    await enqueue("books", "put", slug, next);
    void markToday();
  } catch {
    // Best-effort.
  }
}

export async function remove(slug: string): Promise<void> {
  try {
    await db.books.delete(slug);
    await enqueue("books", "delete", slug);
  } catch {
    // Best-effort.
  }
}

/** Record reading progress (0–1) with an optional label like "chapter 3". */
export async function setProgress(
  slug: string,
  progress: number,
  progressLabel?: string,
): Promise<void> {
  try {
    const row = await db.books.get(slug);
    if (!row) return;
    const next = {
      ...row,
      progress: Math.min(1, Math.max(0, progress)),
      progressLabel: progressLabel ?? row.progressLabel,
      updatedAt: Date.now(),
    };
    await db.books.put(next);
    await enqueue("books", "put", slug, next);
    void markToday();
  } catch {
    // Best-effort.
  }
}

export async function listSaved(): Promise<BookRow[]> {
  try {
    const rows = await db.books.toArray();
    rows.sort((a, b) => a.savedAt - b.savedAt);
    return rows;
  } catch {
    return [];
  }
}
