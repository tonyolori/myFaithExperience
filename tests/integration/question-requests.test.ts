import { afterAll, describe, expect, it } from "vitest";
import { adminClient, anonClient, configured } from "./env";

/**
 * public.question_requests is write-only and anonymous: anyone may insert a
 * question with consent, nobody may read, change or delete one through the
 * API, and the sender cannot set its status.
 */
describe.skipIf(!configured)("question requests", () => {
  const marker = `integration-${Date.now()}`;

  afterAll(async () => {
    await adminClient().from("question_requests").delete().like("question", `${marker}%`);
  });

  it("a guest can send a question with consent", async () => {
    const { error } = await anonClient()
      .from("question_requests")
      .insert({ question: `${marker} why do Muslims go to Mecca?`, consent: true });
    expect(error).toBeNull();
  });

  it("refuses a question without consent", async () => {
    const { error } = await anonClient()
      .from("question_requests")
      .insert({ question: `${marker} no consent given here`, consent: false });
    expect(error).not.toBeNull();
  });

  it("refuses a sender setting the status", async () => {
    const { error } = await anonClient()
      .from("question_requests")
      .insert({ question: `${marker} pretending it is answered`, consent: true, status: "answered" });
    expect(error).not.toBeNull();
  });

  it("nobody can read, change or delete a question through the API", async () => {
    const { data } = await anonClient().from("question_requests").select("*").like("question", `${marker}%`);
    expect(data ?? []).toHaveLength(0);
    await anonClient().from("question_requests").update({ status: "dismissed" }).like("question", `${marker}%`);
    await anonClient().from("question_requests").delete().like("question", `${marker}%`);
    const { data: rows } = await adminClient()
      .from("question_requests")
      .select("status")
      .like("question", `${marker}%`);
    expect(rows).toEqual([{ status: "new" }]);
  });
});
