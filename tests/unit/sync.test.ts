import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/store/db";
import { deriveResults } from "@/lib/store/derived";
import { KV, kvGet } from "@/lib/store/kv";
import * as assessment from "@/lib/store/assessment";
import * as bookmarks from "@/lib/store/bookmarks";
import * as books from "@/lib/store/books";
import * as activity from "@/lib/store/activity";
import * as personal from "@/lib/store/generatedPrayers";
import {
  configureRemote,
  flushOutbox,
  mergeGuestIntoAccount,
  pullAll,
  setAnswersConsent,
} from "@/lib/store/sync";
import { FakeRemote } from "../fakes/fakeRemote";

const ANSWERS = { 0: 3, 1: 2, 2: 1, 5: 4, 6: [0, 1, 2, 3], 10: 1, 15: 2, 20: 2, 23: 3 };

let remote: FakeRemote;

async function seedGuest() {
  // A completed assessment…
  const attempt = await assessment.start();
  for (const [i, v] of Object.entries(ANSWERS)) {
    await assessment.answer(attempt.id, Number(i), v);
  }
  await assessment.complete(attempt.id);
  // …eight bookmarks, three saved books, twelve activity days, one personal prayer.
  for (let i = 0; i < 8; i++) await bookmarks.toggle(`prayer-${i}`);
  for (let i = 0; i < 3; i++) {
    await books.save({ slug: `book-${i}`, title: `Book ${i}`, author: "Someone" });
  }
  const now = Date.now();
  for (let i = 0; i < 12; i++) {
    const day = activity.dayKey(new Date(now - i * 86_400_000));
    await db.activity.put({ day, createdAt: now, updatedAt: now });
    await db.outbox.add({ table: "activity", op: "put", key: day, at: now });
  }
  await personal.save({ prayerText: "Lord, hold me.", scriptureRefs: ["Psalm 34:18"] });
  return attempt.id;
}

beforeEach(async () => {
  await db.delete();
  await db.open();
  remote = new FakeRemote();
  configureRemote(() => remote);
});

describe("mergeGuestIntoAccount", () => {
  it("uploads every local row under the account and loses nothing", async () => {
    const attemptId = await seedGuest();
    remote.signIn("user-a");

    await mergeGuestIntoAccount();

    expect(remote.rows("assessments", "user-a").map((r) => r.id)).toEqual([attemptId]);
    expect(remote.rows("bookmarks", "user-a")).toHaveLength(8);
    expect(remote.rows("saved_books", "user-a")).toHaveLength(3);
    expect(remote.rows("activity_days", "user-a")).toHaveLength(12);
    expect(remote.rows("generated_prayers", "user-a")).toHaveLength(1);
    expect(remote.rows("assessments").every((r) => r.user_id === "user-a")).toBe(true);

    // The account is adopted, the guest id is gone, the outbox is drained.
    expect(await kvGet(KV.ownerUserId)).toBe("user-a");
    expect(await kvGet(KV.guestId)).toBeNull();
    expect(await db.outbox.count()).toBe(0);

    // Derived results travelled; raw answers did not (no consent).
    const a = remote.rows("assessments")[0];
    expect(a.status).toBe("complete");
    expect(a.scores).toEqual(deriveResults(ANSWERS).scores);
    expect(a.answers).toBeNull();
  });

  it("is idempotent: running twice produces no duplicates", async () => {
    await seedGuest();
    remote.signIn("user-a");
    await mergeGuestIntoAccount();
    const before = remote.calls.upsert;

    await mergeGuestIntoAccount();
    expect(remote.calls.upsert).toBe(before); // no-op after adoption

    // Even forcing the upload again (as a retry would) keeps the counts.
    await db.kv.delete(KV.ownerUserId);
    await mergeGuestIntoAccount();
    expect(remote.rows("bookmarks", "user-a")).toHaveLength(8);
    expect(remote.rows("saved_books", "user-a")).toHaveLength(3);
    expect(remote.rows("activity_days", "user-a")).toHaveLength(12);
    expect(remote.rows("assessments", "user-a")).toHaveLength(1);
  });

  it("interrupted halfway and resumed ends in the correct state", async () => {
    await seedGuest();
    remote.signIn("user-a");
    remote.failUpsertAt = 3; // dies after assessments + bookmarks

    await expect(mergeGuestIntoAccount()).rejects.toThrow("simulated");
    expect(await kvGet(KV.ownerUserId)).toBeNull(); // not adopted
    expect(remote.rows("saved_books", "user-a")).toHaveLength(0);
    expect(await db.bookmarks.count()).toBe(8); // local data untouched

    remote.failUpsertAt = null;
    await mergeGuestIntoAccount();
    expect(await kvGet(KV.ownerUserId)).toBe("user-a");
    expect(remote.rows("bookmarks", "user-a")).toHaveLength(8);
    expect(remote.rows("saved_books", "user-a")).toHaveLength(3);
    expect(remote.rows("activity_days", "user-a")).toHaveLength(12);
    expect(await db.outbox.count()).toBe(0);
  });

  it("pulls the account's existing data down after merging", async () => {
    remote.signIn("user-a");
    remote.tables.bookmarks.push({
      id: "x",
      user_id: "user-a",
      item_type: "prayer",
      item_slug: "from-another-device",
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    });
    await bookmarks.toggle("local-one");

    await mergeGuestIntoAccount();

    const local = (await db.bookmarks.toArray()).map((b) => b.slug).sort();
    expect(local).toEqual(["from-another-device", "local-one"]);
  });

  it("never merges one account's local data into another account", async () => {
    await seedGuest();
    remote.signIn("user-a");
    await mergeGuestIntoAccount();
    remote.signOut();

    remote.signIn("user-b");
    await mergeGuestIntoAccount();

    expect(remote.rows("bookmarks", "user-b")).toHaveLength(0);
    expect(remote.rows("bookmarks", "user-a")).toHaveLength(8);
    expect(await kvGet(KV.ownerUserId)).toBe("user-b");
    expect(await db.bookmarks.count()).toBe(0);
  });
});

describe("flushOutbox", () => {
  it("does nothing for guests and keeps the queue", async () => {
    await bookmarks.toggle("a");
    await flushOutbox();
    expect(await db.outbox.count()).toBe(1);
    expect(remote.calls.upsert).toBe(0);
  });

  it("sends the live row and collapses repeated edits into one upsert", async () => {
    remote.signIn("user-a");
    await mergeGuestIntoAccount();
    await books.save({ slug: "b", title: "B", author: "A" });
    await books.setProgress("b", 0.5, "chapter 5");
    await books.toggleDone("b");
    // Three edits to one book (plus the activity-day marker from markToday).
    expect(await db.outbox.filter((e) => e.table === "books").count()).toBe(3);

    const before = remote.upserts.saved_books ?? 0;
    await flushOutbox();
    expect(remote.upserts.saved_books).toBe(before + 1);
    const row = remote.rows("saved_books", "user-a")[0];
    expect(row.done).toBe(true);
    expect(row.progress).toBe(0.5);
    expect(row.progress_label).toBe("chapter 5");
    expect(await db.outbox.count()).toBe(0);
  });

  it("turns put-then-delete into a delete", async () => {
    remote.signIn("user-a");
    await mergeGuestIntoAccount();
    await bookmarks.toggle("gone"); // put
    await flushOutbox();
    expect(remote.rows("bookmarks", "user-a")).toHaveLength(1);
    await bookmarks.toggle("gone"); // delete
    await flushOutbox();
    expect(remote.rows("bookmarks", "user-a")).toHaveLength(0);
  });

  it("offline: queued changes survive failures and flush on reconnect", async () => {
    remote.signIn("user-a");
    await mergeGuestIntoAccount();

    remote.offline = true;
    await bookmarks.toggle("queued-1");
    await bookmarks.toggle("queued-2");
    await expect(flushOutbox()).rejects.toThrow();
    expect(await db.outbox.filter((e) => e.table === "bookmarks").count()).toBe(2);
    expect(await db.bookmarks.count()).toBe(2); // local writes unaffected

    remote.offline = false;
    await flushOutbox();
    expect(await db.outbox.count()).toBe(0);
    expect(remote.rows("bookmarks", "user-a").map((r) => r.item_slug).sort()).toEqual([
      "queued-1",
      "queued-2",
    ]);
  });
});

describe("pullAll and the conflict rule", () => {
  beforeEach(async () => {
    remote.signIn("user-a");
    await mergeGuestIntoAccount();
  });

  it("last write wins by updatedAt, in both directions", async () => {
    await books.save({ slug: "b", title: "B", author: "A" });
    await flushOutbox();

    // Server has a newer edit from another device.
    const server = remote.rows("saved_books", "user-a")[0];
    server.done = true;
    server.updated_at = new Date(Date.now() + 10_000).toISOString();
    await pullAll();
    expect((await db.books.get("b"))?.done).toBe(true);

    // Local edit is newer than the server: server keeps it after flush.
    await db.books.update("b", { done: false, updatedAt: Date.now() + 20_000 });
    await db.outbox.add({ table: "books", op: "put", key: "b", at: Date.now() });
    await flushOutbox();
    expect(remote.rows("saved_books", "user-a")[0].done).toBe(false);

    // A stale upload is ignored by the server's guard.
    await db.books.update("b", { done: true, updatedAt: 1_000 });
    await db.outbox.add({ table: "books", op: "put", key: "b", at: Date.now() });
    await flushOutbox();
    expect(remote.rows("saved_books", "user-a")[0].done).toBe(false);
  });

  it("removes rows deleted on another device, but never pending local ones", async () => {
    await bookmarks.toggle("kept");
    await bookmarks.toggle("removed-elsewhere");
    await flushOutbox();
    remote.tables.bookmarks = remote.tables.bookmarks.filter(
      (r) => r.item_slug !== "removed-elsewhere",
    );
    await bookmarks.toggle("pending-local"); // not flushed yet

    await pullAll();
    const slugs = (await db.bookmarks.toArray()).map((b) => b.slug).sort();
    expect(slugs).toEqual(["kept", "pending-local"]);
  });

  it("renders a completed assessment pulled without answers from its derived fields", async () => {
    const derived = deriveResults(ANSWERS);
    remote.tables.assessments.push({
      id: "22222222-2222-4222-8222-222222222222",
      user_id: "user-a",
      version: 1,
      taken_at: "2026-02-01T00:00:00.000Z",
      completed_at: "2026-02-01T00:10:00.000Z",
      status: "complete",
      current_idx: 24,
      scores: derived.scores,
      levels: derived.levels,
      overall: derived.overall,
      overall_level: derived.overallLevel,
      focus_areas: derived.focusAreas,
      tags: derived.tags,
      doubt_frequency: derived.doubtFrequency,
      answers: null,
      created_at: "2026-02-01T00:00:00.000Z",
      updated_at: "2026-02-01T00:10:00.000Z",
    });
    await pullAll();
    const row = await assessment.latest();
    expect(row?.answers).toEqual({});
    const { resultFromRow } = await import("@/lib/store/derived");
    expect(resultFromRow(row!).areaScores).toEqual(derived.scores);
    expect(resultFromRow(row!).level).toBe(derived.overallLevel);
  });

  it("skips unfinished attempts that arrived without their answers", async () => {
    remote.tables.assessments.push({
      id: "33333333-3333-4333-8333-333333333333",
      user_id: "user-a",
      version: 1,
      taken_at: "2026-02-01T00:00:00.000Z",
      completed_at: null,
      status: "in_progress",
      current_idx: 14,
      answers: null,
      created_at: "2026-02-01T00:00:00.000Z",
      updated_at: "2026-02-01T00:10:00.000Z",
    });
    await pullAll();
    expect(await assessment.inProgress()).toBeNull();
  });
});

describe("consent", () => {
  it("answers are null on the server without consent, upload when granted, and are nulled when revoked", async () => {
    const attemptId = await seedGuest();
    remote.signIn("user-a");
    await mergeGuestIntoAccount();
    expect(remote.rows("assessments")[0].answers).toBeNull();

    await setAnswersConsent(true);
    expect(remote.profiles.get("user-a")?.consentFaithAnswersAt).toBeTruthy();
    expect(remote.rows("assessments")[0].answers).toEqual(ANSWERS);
    expect(remote.rows("assessments")[0].id).toBe(attemptId);

    await setAnswersConsent(false);
    expect(remote.profiles.get("user-a")?.consentFaithAnswersAt).toBeNull();
    expect(remote.rows("assessments")[0].answers).toBeNull();
    // The device keeps its own copy.
    expect((await db.assessments.get(attemptId))?.answers).toEqual(ANSWERS);

    // With consent revoked, later flushes never send answers again.
    await assessment.start();
    await flushOutbox();
    expect(remote.rows("assessments").every((r) => r.answers === null)).toBe(true);
  });
});
