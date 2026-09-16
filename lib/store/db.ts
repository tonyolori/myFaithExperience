import Dexie, { type EntityTable } from "dexie";
import type { AnswerMap } from "@/lib/assessment/types";

export interface KvRow {
  key: string;
  value: string;
}

export interface AssessmentRow {
  id: string;
  version: number;
  startedAt: number;
  updatedAt: number;
  completedAt: number | null;
  /** Current question index, for resume. */
  idx: number;
  answers: AnswerMap;
}

export interface BookmarkRow {
  slug: string;
  createdAt: number;
}

export interface BookRow {
  slug: string;
  title: string;
  author: string;
  savedAt: number;
  done: boolean;
  /** 0–1 reading progress. */
  progress: number;
  /** e.g. "chapter 3" */
  progressLabel?: string;
}

export interface ActivityRow {
  /** Local day as YYYY-MM-DD. */
  day: string;
  createdAt: number;
}

/**
 * Pending writes for a future sync pass. Every mutation appends here so
 * `lib/store/sync.ts` can replay them against a remote target later.
 */
export interface OutboxRow {
  seq?: number;
  table: string;
  op: "put" | "delete";
  key: string;
  payload?: unknown;
  at: number;
}

export class RootedDb extends Dexie {
  kv!: EntityTable<KvRow, "key">;
  assessments!: EntityTable<AssessmentRow, "id">;
  bookmarks!: EntityTable<BookmarkRow, "slug">;
  books!: EntityTable<BookRow, "slug">;
  activity!: EntityTable<ActivityRow, "day">;
  outbox!: EntityTable<OutboxRow, "seq">;

  constructor() {
    super("rooted");
    this.version(1).stores({
      kv: "&key",
      assessments: "&id, startedAt, completedAt, updatedAt",
      bookmarks: "&slug, createdAt",
      books: "&slug, savedAt",
      activity: "&day",
      outbox: "++seq, at",
    });
  }
}

export const db = new RootedDb();

/** Append a change to the outbox; failures are swallowed (sync is optional). */
export async function enqueue(
  table: string,
  op: OutboxRow["op"],
  key: string,
  payload?: unknown,
): Promise<void> {
  try {
    await db.outbox.add({ table, op, key, payload, at: Date.now() });
  } catch {
    // Outbox is best-effort; the local write is the source of truth.
  }
}
