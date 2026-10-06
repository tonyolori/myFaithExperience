import Dexie, { type EntityTable } from "dexie";
import type { AnswerMap, AreaId, Level } from "@/lib/assessment/types";
import { deriveResults } from "./derived";
import { isUuid, uuid } from "./ids";

export interface KvRow {
  key: string;
  value: string;
}

export interface AssessmentRow {
  /** UUID; also the server primary key. */
  id: string;
  version: number;
  startedAt: number;
  updatedAt: number;
  completedAt: number | null;
  /** Current question index, for resume. */
  idx: number;
  /**
   * Raw per-question responses. Special-category data: never uploaded
   * unless the user has given explicit consent. May be empty on a device
   * that pulled this row from the server without consent.
   */
  answers: AnswerMap;
  /** Derived results, filled in by complete(). These sync by default. */
  scores?: Record<AreaId, number> | null;
  levels?: Record<AreaId, Level> | null;
  overall?: number | null;
  overallLevel?: Level | null;
  focusAreas?: AreaId[] | null;
  tags?: string[] | null;
  doubtFrequency?: number | null;
}

export interface BookmarkRow {
  slug: string;
  createdAt: number;
  updatedAt: number;
}

export interface BookRow {
  slug: string;
  title: string;
  author: string;
  savedAt: number;
  updatedAt: number;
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
  updatedAt: number;
}

/** A personal prayer the user chose to save. The request text is never kept. */
export interface GeneratedPrayerRow {
  id: string;
  prayerText: string;
  scriptureRefs: string[];
  createdAt: number;
  updatedAt: number;
}

/** Local tables that have a server counterpart. */
export type SyncTable =
  | "assessments"
  | "bookmarks"
  | "books"
  | "activity"
  | "generatedPrayers";

export const SYNC_TABLES: SyncTable[] = [
  "assessments",
  "bookmarks",
  "books",
  "activity",
  "generatedPrayers",
];

/**
 * Pending writes for sync. Every mutation appends a marker here; the flush
 * re-reads the live local row at send time, so the marker only needs the key.
 * `payload` is kept for debugging and is not what gets uploaded.
 */
export interface OutboxRow {
  seq?: number;
  table: SyncTable;
  op: "put" | "delete";
  key: string;
  payload?: unknown;
  at: number;
  attempts?: number;
}

export class FaithExperienceDb extends Dexie {
  kv!: EntityTable<KvRow, "key">;
  assessments!: EntityTable<AssessmentRow, "id">;
  bookmarks!: EntityTable<BookmarkRow, "slug">;
  books!: EntityTable<BookRow, "slug">;
  activity!: EntityTable<ActivityRow, "day">;
  generatedPrayers!: EntityTable<GeneratedPrayerRow, "id">;
  outbox!: EntityTable<OutboxRow, "seq">;

  constructor() {
    super("myfaithexperience");
    this.version(1).stores({
      kv: "&key",
      assessments: "&id, startedAt, completedAt, updatedAt",
      bookmarks: "&slug, createdAt",
      books: "&slug, savedAt",
      activity: "&day",
      outbox: "++seq, at",
    });

    // v2: every row carries updatedAt (the conflict rule is last write wins
    // by updatedAt); completed assessments carry derived results so they can
    // sync without their answers; ids are real UUIDs; personal prayers.
    this.version(2)
      .stores({
        kv: "&key",
        assessments: "&id, startedAt, completedAt, updatedAt",
        bookmarks: "&slug, createdAt",
        books: "&slug, savedAt",
        activity: "&day",
        generatedPrayers: "&id, createdAt",
        outbox: "++seq, at",
      })
      .upgrade(async (tx) => {
        await tx
          .table<BookmarkRow>("bookmarks")
          .toCollection()
          .modify((row) => {
            row.updatedAt ??= row.createdAt;
          });
        await tx
          .table<BookRow>("books")
          .toCollection()
          .modify((row) => {
            row.updatedAt ??= row.savedAt;
          });
        await tx
          .table<ActivityRow>("activity")
          .toCollection()
          .modify((row) => {
            row.updatedAt ??= row.createdAt;
          });

        const assessments = tx.table<AssessmentRow>("assessments");
        const rows = await assessments.toArray();
        for (const row of rows) {
          const next: AssessmentRow = { ...row };
          if (next.completedAt !== null && !next.scores) {
            Object.assign(next, deriveResults(next.answers ?? {}));
          }
          if (!isUuid(next.id)) {
            await assessments.delete(row.id);
            next.id = uuid();
          }
          await assessments.put(next);
        }
      });
  }
}

export const db = new FaithExperienceDb();

type OutboxListener = () => void;
const outboxListeners = new Set<OutboxListener>();

/** Subscribe to "something was queued" — the sync scheduler uses this. */
export function onOutboxChange(listener: OutboxListener): () => void {
  outboxListeners.add(listener);
  return () => outboxListeners.delete(listener);
}

/** Append a change to the outbox; failures are swallowed (sync is optional). */
export async function enqueue(
  table: SyncTable,
  op: OutboxRow["op"],
  key: string,
  payload?: unknown,
): Promise<void> {
  try {
    await db.outbox.add({ table, op, key, payload, at: Date.now() });
    for (const l of outboxListeners) {
      try {
        l();
      } catch {
        // Listeners must never break a local write.
      }
    }
  } catch {
    // Outbox is best-effort; the local write is the source of truth.
  }
}
