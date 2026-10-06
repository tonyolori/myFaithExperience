import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  adminClient,
  configured,
  createUser,
  removeUser,
  sampleRows,
  USER_TABLES,
  type TestUser,
} from "./env";

describe.skipIf(!configured)("consent — answers never persist without it", () => {
  let u: TestUser;

  beforeAll(async () => {
    u = await createUser("consent");
  });
  afterAll(async () => {
    await removeUser(u);
  });

  it("stores NULL answers by default, even when the client sends them", async () => {
    const row = sampleRows(u.id).assessments;
    const { error } = await u.client.from("assessments").insert(row);
    expect(error).toBeNull();
    const { data } = await u.client.from("assessments").select("answers, scores").eq("id", String(row.id)).single();
    expect(data?.answers).toBeNull();
    expect(data?.scores).toEqual(row.scores); // derived data still syncs
  });

  it("uploads answers once consent is granted, and nulls them everywhere when revoked", async () => {
    const { data: stamp, error } = await u.client.rpc("set_answers_consent", { granted: true });
    expect(error).toBeNull();
    expect(stamp).toBeTruthy();

    const row: Record<string, unknown> = {
      ...sampleRows(u.id).assessments,
      updated_at: new Date(Date.now() + 1000).toISOString(),
    };
    const { error: upsertError } = await u.client
      .from("assessments")
      .upsert(row, { onConflict: "id" });
    expect(upsertError).toBeNull();
    // Only the row written after consent: the previous test's row was stored
    // without consent, and correctly stays NULL.
    const { data: withAnswers } = await u.client
      .from("assessments")
      .select("answers")
      .eq("id", String(row.id))
      .single();
    expect(withAnswers?.answers).toEqual(row.answers);

    const { error: revokeError } = await u.client.rpc("set_answers_consent", { granted: false });
    expect(revokeError).toBeNull();
    const { data: profile } = await u.client.from("profiles").select("consent_faith_answers_at").single();
    expect(profile?.consent_faith_answers_at).toBeNull();
    const { data: after } = await u.client.from("assessments").select("answers");
    expect(after?.every((r) => r.answers === null)).toBe(true);
  });
});

describe.skipIf(!configured)("last write wins by updated_at", () => {
  let u: TestUser;
  beforeAll(async () => {
    u = await createUser("lww");
  });
  afterAll(async () => {
    await removeUser(u);
  });

  it("ignores an upsert older than the stored row", async () => {
    const newer = new Date(Date.now() + 60_000).toISOString();
    const older = new Date(Date.now() - 60_000).toISOString();
    const base = sampleRows(u.id).saved_books;
    expect((await u.client.from("saved_books").insert({ ...base, done: true, updated_at: newer })).error).toBeNull();
    expect(
      (await u.client.from("saved_books").upsert({ ...base, done: false, updated_at: older }, { onConflict: "user_id,book_slug" })).error,
    ).toBeNull();
    const { data } = await u.client.from("saved_books").select("done").single();
    expect(data?.done).toBe(true);
  });

  it("dedupes on the unique keys instead of duplicating", async () => {
    const base = sampleRows(u.id).activity_days;
    for (let i = 0; i < 3; i++) {
      const { error } = await u.client
        .from("activity_days")
        .upsert(base, { onConflict: "user_id,day" });
      expect(error).toBeNull();
    }
    const { data } = await u.client.from("activity_days").select("id");
    expect(data).toHaveLength(1);
  });
});

describe.skipIf(!configured)("account — export and delete", () => {
  let u: TestUser;
  beforeAll(async () => {
    u = await createUser("account");
    const rows = sampleRows(u.id);
    for (const table of USER_TABLES) {
      const { error } = await u.client.from(table).insert(rows[table]);
      expect(error, table).toBeNull();
    }
  });
  afterAll(async () => {
    await removeUser(u);
  });

  it("export returns every row as one JSON document", async () => {
    const { data, error } = await u.client.rpc("export_my_data");
    expect(error).toBeNull();
    const doc = data as Record<string, unknown[]> & { profile: { id: string }; user_id: string };
    expect(doc.user_id).toBe(u.id);
    expect(doc.profile.id).toBe(u.id);
    for (const table of USER_TABLES) expect(doc[table], table).toHaveLength(1);
    expect((doc.assessments[0] as { answers: unknown }).answers).toBeNull();
  });

  it("delete removes the auth user and cascades through every table", async () => {
    const { error } = await u.client.rpc("delete_my_account");
    expect(error).toBeNull();

    const admin = adminClient();
    for (const table of [...USER_TABLES, "profiles"] as const) {
      const column = table === "profiles" ? "id" : "user_id";
      const { data } = await admin.from(table).select("*").eq(column, u.id);
      expect(data, table).toEqual([]);
    }
    const { data: gone } = await admin.auth.admin.getUserById(u.id);
    expect(gone.user).toBeNull();
  });

  it("delete cannot be called anonymously", async () => {
    const { anonClient } = await import("./env");
    const { error } = await anonClient().rpc("delete_my_account");
    expect(error).not.toBeNull();
  });
});
