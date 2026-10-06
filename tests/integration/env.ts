import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Credentials for a real Supabase stack. Locally: `eval "$(npx supabase
 * status -o env)"` after `npx supabase start`. In CI the workflow exports
 * the NEXT_PUBLIC_* / SUPABASE_SERVICE_ROLE_KEY names.
 */
export const URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? process.env.API_URL ?? "";
export const ANON_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
  process.env.SUPABASE_ANON_KEY ??
  process.env.ANON_KEY ??
  "";
export const SERVICE_ROLE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SERVICE_ROLE_KEY ?? "";

export const configured = Boolean(URL && ANON_KEY && SERVICE_ROLE_KEY);

const noPersist = { auth: { persistSession: false, autoRefreshToken: false } };

/** Service-role client: tests only, to create and remove throwaway users. */
export function adminClient(): SupabaseClient {
  return createClient(URL, SERVICE_ROLE_KEY, noPersist);
}

export function anonClient(): SupabaseClient {
  return createClient(URL, ANON_KEY, noPersist);
}

export interface TestUser {
  id: string;
  email: string;
  client: SupabaseClient;
}

/** Create a confirmed user and return a client signed in as them. */
export async function createUser(label: string): Promise<TestUser> {
  const admin = adminClient();
  const email = `${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@myfaithexperience.test`;
  const password = `pw-${Math.random().toString(36).slice(2)}-Aa1!`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: `Test ${label}` },
  });
  if (error || !data.user) throw error ?? new Error("createUser failed");
  const client = anonClient();
  const signIn = await client.auth.signInWithPassword({ email, password });
  if (signIn.error) throw signIn.error;
  return { id: data.user.id, email, client };
}

export async function removeUser(user: TestUser | null | undefined): Promise<void> {
  if (!user) return;
  await adminClient().auth.admin.deleteUser(user.id).catch(() => {});
}

export const now = () => new Date().toISOString();

export type UserTable =
  | "assessments"
  | "bookmarks"
  | "saved_books"
  | "activity_days"
  | "generated_prayers";

export const USER_TABLES: UserTable[] = [
  "assessments",
  "bookmarks",
  "saved_books",
  "activity_days",
  "generated_prayers",
];

type Row = Record<string, unknown>;

/** One row per user-data table, keyed by user id. */
export function sampleRows(userId: string, stamp = now()): Record<UserTable, Row> {
  return {
    assessments: {
      id: crypto.randomUUID(),
      user_id: userId,
      version: 1,
      taken_at: stamp,
      completed_at: stamp,
      status: "complete",
      current_idx: 24,
      scores: { bible: 50, prayer: 60, salvation: 70, discipline: 40, faith: 55 },
      levels: {
        bible: "Developing",
        prayer: "Developing",
        salvation: "Growing",
        discipline: "Beginner",
        faith: "Developing",
      },
      overall: 55,
      overall_level: "Developing",
      focus_areas: ["discipline", "bible"],
      tags: ["bible:where-to-start"],
      doubt_frequency: 2,
      answers: { "0": 2, "5": 3 },
      updated_at: stamp,
    },
    bookmarks: {
      user_id: userId,
      item_type: "prayer",
      item_slug: "a-prayer-for-anxious-nights",
      updated_at: stamp,
    },
    saved_books: {
      user_id: userId,
      book_slug: "a-praying-life",
      title: "A praying life",
      author: "Paul Miller",
      saved_at: stamp,
      updated_at: stamp,
    },
    activity_days: { user_id: userId, day: "2026-09-17", updated_at: stamp },
    generated_prayers: {
      id: crypto.randomUUID(),
      user_id: userId,
      prayer_text: "Lord, hold me.",
      scripture_refs: ["Psalm 34:18"],
      updated_at: stamp,
    },
  };
}
