/**
 * Row ⇄ server-row mapping. One spec per Dexie table. Columns are the
 * snake_case spelling of the local fields; the only real logic is the
 * privacy rule on `answers` and the "not resumable here" rule on pull.
 */
import type { AnswerMap, AreaId, Level } from "@/lib/assessment/types";
import type {
  ActivityRow,
  AssessmentRow,
  BookmarkRow,
  BookRow,
  GeneratedPrayerRow,
  SyncTable,
} from "../db";
import type { RemoteTable } from "@/lib/supabase/types";
import type { RemoteRow } from "./remote";

export interface EncodeContext {
  userId: string;
  /** profiles.consent_faith_answers_at is set. Without it, answers stay local. */
  consent: boolean;
}

export interface TableSpec<L> {
  local: SyncTable;
  remote: RemoteTable;
  /** Unique constraint the upsert targets. */
  onConflict: string;
  /** Column deletes are keyed by, plus any fixed filter (e.g. item_type). */
  deleteColumn: string;
  deleteFilter?: Record<string, string>;
  localKey(row: L): string;
  localKeyOfRemote(row: RemoteRow): string;
  remoteUpdatedAt(row: RemoteRow): number;
  toRemote(row: L, ctx: EncodeContext): RemoteRow;
  /** null means "this row is not representable locally" — skip it. */
  fromRemote(row: RemoteRow): L | null;
  /** Optional field-level merge when the remote row is newer. */
  merge?(local: L, remote: L): L;
}

const iso = (ms: number) => new Date(ms).toISOString();
const ms = (value: unknown) => {
  const t = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(t) ? t : 0;
};
const str = (value: unknown) => (typeof value === "string" ? value : "");
const num = (value: unknown, fallback = 0) => {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
};
const strArr = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

function isAnswerMap(value: unknown): value is AnswerMap {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return Object.values(value as Record<string, unknown>).every(
    (v) =>
      typeof v === "number" ||
      (Array.isArray(v) && v.every((x) => typeof x === "number")),
  );
}

export const assessmentSpec: TableSpec<AssessmentRow> = {
  local: "assessments",
  remote: "assessments",
  onConflict: "id",
  deleteColumn: "id",
  localKey: (r) => r.id,
  localKeyOfRemote: (r) => str(r.id),
  remoteUpdatedAt: (r) => ms(r.updated_at),
  toRemote(row, ctx) {
    return {
      id: row.id,
      user_id: ctx.userId,
      version: row.version,
      taken_at: iso(row.startedAt),
      completed_at: row.completedAt === null ? null : iso(row.completedAt),
      status: row.completedAt === null ? "in_progress" : "complete",
      current_idx: row.idx,
      scores: row.scores ?? null,
      levels: row.levels ?? null,
      overall: row.overall ?? null,
      overall_level: row.overallLevel ?? null,
      focus_areas: row.focusAreas ?? null,
      tags: row.tags ?? null,
      doubt_frequency: row.doubtFrequency ?? null,
      // The privacy rule. Raw answers leave the browser only with consent.
      answers: ctx.consent ? row.answers : null,
      created_at: iso(row.startedAt),
      updated_at: iso(row.updatedAt),
    };
  },
  fromRemote(r) {
    const completedAt = r.completed_at ? ms(r.completed_at) : null;
    const answers: AnswerMap = isAnswerMap(r.answers) ? r.answers : {};
    // An unfinished attempt without its answers cannot be resumed here.
    if (completedAt === null && Object.keys(answers).length === 0) return null;
    return {
      id: str(r.id),
      version: num(r.version, 1),
      startedAt: ms(r.taken_at),
      updatedAt: ms(r.updated_at),
      completedAt,
      idx: num(r.current_idx),
      answers,
      scores: (r.scores as Record<AreaId, number> | null) ?? null,
      levels: (r.levels as Record<AreaId, Level> | null) ?? null,
      overall: r.overall === null || r.overall === undefined ? null : num(r.overall),
      overallLevel: (r.overall_level as Level | null) ?? null,
      focusAreas: (r.focus_areas as AreaId[] | null) ?? null,
      tags: r.tags === null || r.tags === undefined ? null : strArr(r.tags),
      doubtFrequency:
        r.doubt_frequency === null || r.doubt_frequency === undefined
          ? null
          : num(r.doubt_frequency),
    };
  },
  merge(local, remote) {
    // Never let a consent-less server copy erase the answers this device has.
    const remoteHasAnswers = Object.keys(remote.answers).length > 0;
    return { ...remote, answers: remoteHasAnswers ? remote.answers : local.answers };
  },
};

export const bookmarkSpec: TableSpec<BookmarkRow> = {
  local: "bookmarks",
  remote: "bookmarks",
  onConflict: "user_id,item_type,item_slug",
  deleteColumn: "item_slug",
  deleteFilter: { item_type: "prayer" },
  localKey: (r) => r.slug,
  localKeyOfRemote: (r) => str(r.item_slug),
  remoteUpdatedAt: (r) => ms(r.updated_at),
  toRemote(row, ctx) {
    return {
      user_id: ctx.userId,
      item_type: "prayer",
      item_slug: row.slug,
      created_at: iso(row.createdAt),
      updated_at: iso(row.updatedAt),
    };
  },
  fromRemote(r) {
    if (r.item_type !== "prayer") return null;
    return {
      slug: str(r.item_slug),
      createdAt: ms(r.created_at),
      updatedAt: ms(r.updated_at),
    };
  },
};

export const bookSpec: TableSpec<BookRow> = {
  local: "books",
  remote: "saved_books",
  onConflict: "user_id,book_slug",
  deleteColumn: "book_slug",
  localKey: (r) => r.slug,
  localKeyOfRemote: (r) => str(r.book_slug),
  remoteUpdatedAt: (r) => ms(r.updated_at),
  toRemote(row, ctx) {
    return {
      user_id: ctx.userId,
      book_slug: row.slug,
      title: row.title,
      author: row.author,
      saved_at: iso(row.savedAt),
      done: row.done,
      progress: row.progress,
      progress_label: row.progressLabel ?? null,
      created_at: iso(row.savedAt),
      updated_at: iso(row.updatedAt),
    };
  },
  fromRemote(r) {
    const row: BookRow = {
      slug: str(r.book_slug),
      title: str(r.title),
      author: str(r.author),
      savedAt: ms(r.saved_at),
      updatedAt: ms(r.updated_at),
      done: Boolean(r.done),
      progress: Math.min(1, Math.max(0, num(r.progress))),
    };
    if (typeof r.progress_label === "string") row.progressLabel = r.progress_label;
    return row;
  },
};

export const activitySpec: TableSpec<ActivityRow> = {
  local: "activity",
  remote: "activity_days",
  onConflict: "user_id,day",
  deleteColumn: "day",
  localKey: (r) => r.day,
  localKeyOfRemote: (r) => str(r.day),
  remoteUpdatedAt: (r) => ms(r.updated_at),
  toRemote(row, ctx) {
    return {
      user_id: ctx.userId,
      day: row.day,
      created_at: iso(row.createdAt),
      updated_at: iso(row.updatedAt),
    };
  },
  fromRemote(r) {
    const day = str(r.day).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
    return { day, createdAt: ms(r.created_at), updatedAt: ms(r.updated_at) };
  },
};

export const generatedPrayerSpec: TableSpec<GeneratedPrayerRow> = {
  local: "generatedPrayers",
  remote: "generated_prayers",
  onConflict: "id",
  deleteColumn: "id",
  localKey: (r) => r.id,
  localKeyOfRemote: (r) => str(r.id),
  remoteUpdatedAt: (r) => ms(r.updated_at),
  toRemote(row, ctx) {
    return {
      id: row.id,
      user_id: ctx.userId,
      prayer_text: row.prayerText,
      scripture_refs: row.scriptureRefs,
      created_at: iso(row.createdAt),
      updated_at: iso(row.updatedAt),
    };
  },
  fromRemote(r) {
    return {
      id: str(r.id),
      prayerText: str(r.prayer_text),
      scriptureRefs: strArr(r.scripture_refs),
      createdAt: ms(r.created_at),
      updatedAt: ms(r.updated_at),
    };
  },
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const SPECS: Record<SyncTable, TableSpec<any>> = {
  assessments: assessmentSpec,
  bookmarks: bookmarkSpec,
  books: bookSpec,
  activity: activitySpec,
  generatedPrayers: generatedPrayerSpec,
};
