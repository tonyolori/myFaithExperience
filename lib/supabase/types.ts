/**
 * Hand-maintained mirror of supabase/migrations: the row shapes the codec
 * and the tests work with. supabase-js itself is used untyped (table names
 * are dynamic in the sync layer); the schema is the source of truth.
 */
import type { AreaId, Level } from "@/lib/assessment/types";

type Json = string | number | boolean | null | { [key: string]: Json } | Json[];

export interface ProfileRow {
  id: string;
  display_name: string | null;
  consent_faith_answers_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AssessmentRemote {
  id: string;
  user_id: string;
  version: number;
  taken_at: string;
  completed_at: string | null;
  status: "in_progress" | "complete";
  current_idx: number;
  scores: Record<AreaId, number> | null;
  levels: Record<AreaId, Level> | null;
  overall: number | null;
  overall_level: string | null;
  focus_areas: string[] | null;
  tags: string[] | null;
  doubt_frequency: number | null;
  answers: Json | null;
  created_at: string;
  updated_at: string;
}

export interface BookmarkRemote {
  id: string;
  user_id: string;
  item_type: "prayer" | "question" | "resource";
  item_slug: string;
  created_at: string;
  updated_at: string;
}

export interface SavedBookRemote {
  id: string;
  user_id: string;
  book_slug: string;
  title: string;
  author: string;
  saved_at: string;
  done: boolean;
  progress: number;
  progress_label: string | null;
  created_at: string;
  updated_at: string;
}

export interface ActivityDayRemote {
  id: string;
  user_id: string;
  day: string;
  created_at: string;
  updated_at: string;
}

export interface GeneratedPrayerRemote {
  id: string;
  user_id: string;
  prayer_text: string;
  scripture_refs: string[];
  created_at: string;
  updated_at: string;
}

export type RemoteTable =
  | "profiles"
  | "assessments"
  | "bookmarks"
  | "saved_books"
  | "activity_days"
  | "generated_prayers";
