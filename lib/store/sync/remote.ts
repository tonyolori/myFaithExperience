import type { SupabaseClient } from "@supabase/supabase-js";
import type { ProfileRow, RemoteTable } from "@/lib/supabase/types";

export interface RemoteUser {
  id: string;
  email: string | null;
  /** Name from the identity provider, when there is one (Google). */
  name: string | null;
}

export interface RemoteProfile {
  id: string;
  displayName: string | null;
  consentFaithAnswersAt: string | null;
}

export type RemoteRow = Record<string, unknown>;

/**
 * The narrow slice of the server the sync layer talks to. Tests provide an
 * in-memory implementation with the same unique-constraint and
 * last-write-wins semantics as the Postgres schema.
 */
export interface Remote {
  currentUser(): Promise<RemoteUser | null>;
  getProfile(userId: string): Promise<RemoteProfile | null>;
  updateProfile(
    userId: string,
    patch: { display_name?: string | null },
  ): Promise<void>;
  /** Insert-or-update on `onConflict`; the server skips rows older than stored. */
  upsert(table: RemoteTable, rows: RemoteRow[], onConflict: string): Promise<void>;
  /** Delete the user's rows whose `column` is in `values` (plus any extra equality filters). */
  deleteIn(
    table: RemoteTable,
    userId: string,
    column: string,
    values: string[],
    extra?: Record<string, string>,
  ): Promise<void>;
  selectAll(table: RemoteTable, userId: string): Promise<RemoteRow[]>;
  setConsent(granted: boolean): Promise<string | null>;
  exportData(): Promise<unknown>;
  deleteAccount(): Promise<void>;
}

const PAGE = 1000;

/** Real implementation over supabase-js. Every call goes through RLS. */
export function supabaseRemote(client: SupabaseClient): Remote {
  const untyped = client;

  return {
    async currentUser() {
      const { data } = await client.auth.getSession();
      const u = data.session?.user;
      if (!u) return null;
      const meta = (u.user_metadata ?? {}) as Record<string, unknown>;
      const name =
        (typeof meta.full_name === "string" && meta.full_name) ||
        (typeof meta.name === "string" && meta.name) ||
        null;
      return { id: u.id, email: u.email ?? null, name };
    },

    async getProfile(userId) {
      const { data, error } = await client
        .from("profiles")
        .select("id, display_name, consent_faith_answers_at")
        .eq("id", userId)
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const row = data as Pick<ProfileRow, "id" | "display_name" | "consent_faith_answers_at">;
      return {
        id: row.id,
        displayName: row.display_name,
        consentFaithAnswersAt: row.consent_faith_answers_at,
      };
    },

    async updateProfile(userId, patch) {
      const { error } = await client
        .from("profiles")
        .update(patch)
        .eq("id", userId);
      if (error) throw error;
    },

    async upsert(table, rows, onConflict) {
      if (rows.length === 0) return;
      const { error } = await untyped
        .from(table)
        .upsert(rows, { onConflict, ignoreDuplicates: false });
      if (error) throw error;
    },

    async deleteIn(table, userId, column, values, extra) {
      if (values.length === 0) return;
      let q = untyped.from(table).delete().eq("user_id", userId).in(column, values);
      for (const [k, v] of Object.entries(extra ?? {})) q = q.eq(k, v);
      const { error } = await q;
      if (error) throw error;
    },

    async selectAll(table, userId) {
      const out: RemoteRow[] = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await untyped
          .from(table)
          .select("*")
          .eq("user_id", userId)
          .order("updated_at", { ascending: true })
          .range(from, from + PAGE - 1);
        if (error) throw error;
        const page = (data ?? []) as RemoteRow[];
        out.push(...page);
        if (page.length < PAGE) break;
      }
      return out;
    },

    async setConsent(granted) {
      const { data, error } = await client.rpc("set_answers_consent", { granted });
      if (error) throw error;
      return (data as string | null) ?? null;
    },

    async exportData() {
      const { data, error } = await client.rpc("export_my_data");
      if (error) throw error;
      return data;
    },

    async deleteAccount() {
      const { error } = await client.rpc("delete_my_account");
      if (error) throw error;
    },
  };
}
