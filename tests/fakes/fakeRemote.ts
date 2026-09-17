/**
 * In-memory stand-in for the server with the same semantics the Postgres
 * schema enforces: unique keys per table, upsert = insert-or-update, and a
 * last-write-wins guard that ignores rows older than what is stored. Also
 * enforces the consent rule (answers forced to null without consent) so the
 * privacy tests mean something.
 */
import type {
  Remote,
  RemoteProfile,
  RemoteRow,
  RemoteUser,
} from "@/lib/store/sync/remote";
import type { RemoteTable } from "@/lib/supabase/types";

const UNIQUE: Record<RemoteTable, string[]> = {
  profiles: ["id"],
  assessments: ["id"],
  bookmarks: ["user_id", "item_type", "item_slug"],
  saved_books: ["user_id", "book_slug"],
  activity_days: ["user_id", "day"],
  generated_prayers: ["id"],
};

export class FakeRemote implements Remote {
  user: RemoteUser | null = null;
  profiles = new Map<string, RemoteProfile>();
  tables: Record<RemoteTable, RemoteRow[]> = {
    profiles: [],
    assessments: [],
    bookmarks: [],
    saved_books: [],
    activity_days: [],
    generated_prayers: [],
  };
  /** Counts of calls, for assertions on batching and idempotence. */
  calls = { upsert: 0, deleteIn: 0, selectAll: 0 };
  /** Upsert calls per table. */
  upserts: Partial<Record<RemoteTable, number>> = {};
  /** Throw on the Nth upsert (1-based) to simulate an interrupted merge. */
  failUpsertAt: number | null = null;
  /** Throw on every network call (offline). */
  offline = false;

  signIn(id: string, email = `${id}@example.com`, name: string | null = null) {
    this.user = { id, email, name };
    if (!this.profiles.has(id)) {
      this.profiles.set(id, { id, displayName: name, consentFaithAnswersAt: null });
    }
  }

  signOut() {
    this.user = null;
  }

  private net() {
    if (this.offline) throw new Error("fetch failed");
  }

  private key(table: RemoteTable, row: RemoteRow): string {
    return UNIQUE[table].map((c) => String(row[c])).join("|");
  }

  rows(table: RemoteTable, userId?: string): RemoteRow[] {
    return this.tables[table].filter((r) => !userId || r.user_id === userId);
  }

  async currentUser() {
    return this.user;
  }

  async getProfile(userId: string) {
    this.net();
    return this.profiles.get(userId) ?? null;
  }

  async updateProfile(userId: string, patch: { display_name?: string | null }) {
    this.net();
    const p = this.profiles.get(userId);
    if (p && patch.display_name !== undefined) p.displayName = patch.display_name;
  }

  async upsert(table: RemoteTable, rows: RemoteRow[], onConflict: string) {
    this.net();
    this.calls.upsert += 1;
    this.upserts[table] = (this.upserts[table] ?? 0) + 1;
    if (this.failUpsertAt !== null && this.calls.upsert === this.failUpsertAt) {
      throw new Error("simulated network failure");
    }
    if (onConflict.split(",").sort().join() !== [...UNIQUE[table]].sort().join()) {
      throw new Error(`onConflict "${onConflict}" does not match a unique constraint on ${table}`);
    }
    const store = this.tables[table];
    for (const incoming of rows) {
      if (!this.user || incoming.user_id !== this.user.id) {
        throw new Error("row level security: user_id must equal auth.uid()");
      }
      const row = { ...incoming };
      if (table === "assessments") {
        const consent = this.profiles.get(String(row.user_id))?.consentFaithAnswersAt;
        if (!consent) row.answers = null; // enforce_answers_consent trigger
      }
      const k = this.key(table, row);
      const idx = store.findIndex((r) => this.key(table, r) === k);
      if (idx === -1) {
        store.push({ id: crypto.randomUUID(), created_at: row.created_at ?? new Date().toISOString(), ...row });
      } else {
        const existing = store[idx];
        if (String(row.updated_at) < String(existing.updated_at)) continue; // lww_guard
        store[idx] = { ...existing, ...row, id: existing.id };
      }
    }
  }

  async deleteIn(
    table: RemoteTable,
    userId: string,
    column: string,
    values: string[],
    extra?: Record<string, string>,
  ) {
    this.net();
    this.calls.deleteIn += 1;
    this.tables[table] = this.tables[table].filter((r) => {
      if (r.user_id !== userId) return true;
      if (!values.includes(String(r[column]))) return true;
      for (const [k, v] of Object.entries(extra ?? {})) if (r[k] !== v) return true;
      return false;
    });
  }

  async selectAll(table: RemoteTable, userId: string) {
    this.net();
    this.calls.selectAll += 1;
    return this.rows(table, userId).map((r) => ({ ...r }));
  }

  async setConsent(granted: boolean) {
    this.net();
    if (!this.user) throw new Error("not signed in");
    const p = this.profiles.get(this.user.id)!;
    if (granted) {
      p.consentFaithAnswersAt ??= new Date().toISOString();
      return p.consentFaithAnswersAt;
    }
    p.consentFaithAnswersAt = null;
    for (const r of this.tables.assessments) {
      if (r.user_id === this.user.id) r.answers = null;
    }
    return null;
  }

  async exportData() {
    this.net();
    if (!this.user) throw new Error("not signed in");
    const uid = this.user.id;
    return {
      exported_at: new Date().toISOString(),
      user_id: uid,
      profile: this.profiles.get(uid) ?? null,
      assessments: this.rows("assessments", uid),
      bookmarks: this.rows("bookmarks", uid),
      saved_books: this.rows("saved_books", uid),
      activity_days: this.rows("activity_days", uid),
      generated_prayers: this.rows("generated_prayers", uid),
    };
  }

  async deleteAccount() {
    this.net();
    if (!this.user) throw new Error("not signed in");
    const uid = this.user.id;
    for (const t of Object.keys(this.tables) as RemoteTable[]) {
      this.tables[t] = this.tables[t].filter((r) => r.user_id !== uid);
    }
    this.profiles.delete(uid);
    this.user = null;
  }
}
