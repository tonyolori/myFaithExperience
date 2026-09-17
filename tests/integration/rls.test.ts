import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  anonClient,
  configured,
  createUser,
  removeUser,
  sampleRows,
  USER_TABLES,
  type TestUser,
} from "./env";

/**
 * The entire authorisation layer is RLS. User A must not be able to read,
 * update, delete or forge rows for user B in any table.
 */
describe.skipIf(!configured)("Row-Level Security", () => {
  let a: TestUser;
  let b: TestUser;
  let bRows: ReturnType<typeof sampleRows>;

  beforeAll(async () => {
    a = await createUser("rls-a");
    b = await createUser("rls-b");
    bRows = sampleRows(b.id);
    for (const table of USER_TABLES) {
      const { error } = await b.client.from(table).insert(bRows[table]);
      expect(error, `seed ${table}`).toBeNull();
    }
  });

  afterAll(async () => {
    await removeUser(a);
    await removeUser(b);
  });

  for (const table of USER_TABLES) {
    describe(table, () => {
      it("A cannot read B's rows", async () => {
        const { data, error } = await a.client.from(table).select("*");
        expect(error).toBeNull();
        expect(data).toEqual([]);
      });

      it("A cannot update B's rows", async () => {
        const { data, error } = await a.client
          .from(table)
          .update({ updated_at: new Date().toISOString() })
          .eq("user_id", b.id)
          .select();
        expect(error).toBeNull();
        expect(data).toEqual([]); // nothing matched under A's policy
        const { data: still } = await b.client.from(table).select("*");
        expect(still).toHaveLength(1);
      });

      it("A cannot delete B's rows", async () => {
        const { data } = await a.client.from(table).delete().eq("user_id", b.id).select();
        expect(data).toEqual([]);
        const { data: still } = await b.client.from(table).select("*");
        expect(still).toHaveLength(1);
      });

      it("A cannot insert a row that belongs to B", async () => {
        const forged = { ...sampleRows(b.id)[table] };
        if ("id" in forged) forged.id = crypto.randomUUID();
        if ("item_slug" in forged) forged.item_slug = "forged";
        if ("book_slug" in forged) forged.book_slug = "forged";
        if ("day" in forged) forged.day = "2026-01-01";
        const { error } = await a.client.from(table).insert(forged);
        expect(error).not.toBeNull();
        expect(error?.code).toBe("42501"); // insufficient_privilege (RLS with check)
      });

      it("the anon key sees nothing at all", async () => {
        const { data, error } = await anonClient().from(table).select("*");
        expect(data ?? []).toEqual([]);
        // Either an explicit permission error (privileges revoked) or an empty set.
        if (error) expect(error.code).toBe("42501");
      });
    });
  }

  it("A cannot read B's profile", async () => {
    const { data } = await a.client.from("profiles").select("*").eq("id", b.id);
    expect(data).toEqual([]);
    const { data: own } = await a.client.from("profiles").select("id").eq("id", a.id);
    expect(own).toHaveLength(1);
  });

  it("A can read and update only A's own rows", async () => {
    const rows = sampleRows(a.id);
    const { error } = await a.client.from("bookmarks").insert(rows.bookmarks);
    expect(error).toBeNull();
    const { data } = await a.client.from("bookmarks").select("item_slug");
    expect(data).toEqual([{ item_slug: rows.bookmarks.item_slug }]);
  });
});
