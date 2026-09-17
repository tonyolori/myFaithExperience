import { describe, expect, it } from "vitest";
import {
  activitySpec,
  assessmentSpec,
  bookmarkSpec,
  bookSpec,
  generatedPrayerSpec,
} from "@/lib/store/sync/codec";
import { deriveResults } from "@/lib/store/derived";
import { isUuid, uuid } from "@/lib/store/ids";

const ctx = { userId: "user-a", consent: false };
const ANSWERS = { 0: 3, 5: 4, 6: [0, 1], 10: 1, 15: 2, 20: 2, 23: 3 };

describe("codec round trips", () => {
  it("assessment: derived fields travel, answers only with consent", () => {
    const local = {
      id: uuid(),
      version: 1,
      startedAt: 1_700_000_000_000,
      updatedAt: 1_700_000_500_000,
      completedAt: 1_700_000_400_000,
      idx: 24,
      answers: ANSWERS,
      ...deriveResults(ANSWERS),
    };
    const remote = assessmentSpec.toRemote(local, ctx);
    expect(remote.answers).toBeNull();
    expect(remote.status).toBe("complete");
    expect(remote.taken_at).toBe(new Date(local.startedAt).toISOString());
    expect(remote.user_id).toBe("user-a");

    const withConsent = assessmentSpec.toRemote(local, { ...ctx, consent: true });
    expect(withConsent.answers).toEqual(ANSWERS);

    const back = assessmentSpec.fromRemote(withConsent);
    expect(back).toEqual(local);
  });

  it("assessment: unfinished rows without answers are not representable", () => {
    const remote = assessmentSpec.toRemote(
      {
        id: uuid(),
        version: 1,
        startedAt: 1,
        updatedAt: 2,
        completedAt: null,
        idx: 3,
        answers: { 0: 1 },
      },
      ctx,
    );
    expect(assessmentSpec.fromRemote(remote)).toBeNull();
    expect(assessmentSpec.fromRemote({ ...remote, answers: { 0: 1 } })?.idx).toBe(3);
  });

  it("bookmark, book, activity and personal prayer round-trip exactly", () => {
    const bookmark = { slug: "a-prayer", createdAt: 1000, updatedAt: 2000 };
    expect(bookmarkSpec.fromRemote(bookmarkSpec.toRemote(bookmark, ctx))).toEqual(bookmark);
    expect(bookmarkSpec.fromRemote({ item_type: "question", item_slug: "q" })).toBeNull();

    const book = {
      slug: "b",
      title: "B",
      author: "A",
      savedAt: 1000,
      updatedAt: 2000,
      done: true,
      progress: 0.4,
      progressLabel: "chapter 4",
    };
    expect(bookSpec.fromRemote(bookSpec.toRemote(book, ctx))).toEqual(book);

    const day = { day: "2026-09-17", createdAt: 1000, updatedAt: 2000 };
    expect(activitySpec.fromRemote(activitySpec.toRemote(day, ctx))).toEqual(day);
    expect(activitySpec.fromRemote({ day: "not a date" })).toBeNull();

    const prayer = {
      id: uuid(),
      prayerText: "Lord.",
      scriptureRefs: ["Psalm 23:1"],
      createdAt: 1000,
      updatedAt: 2000,
    };
    expect(generatedPrayerSpec.fromRemote(generatedPrayerSpec.toRemote(prayer, ctx))).toEqual(
      prayer,
    );
  });
});

describe("ids", () => {
  it("always produces v4 UUIDs", () => {
    for (let i = 0; i < 50; i++) expect(isUuid(uuid())).toBe(true);
    expect(isUuid("a-1700000000000-abc")).toBe(false);
  });
});
