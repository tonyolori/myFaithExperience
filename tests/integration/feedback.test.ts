import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminClient, anonClient, configured, createUser, removeUser, type TestUser } from "./env";

/**
 * public.feedback is write-only and anonymous: anyone may insert, nobody may
 * read, change or delete through the API, and content (what someone wrote and
 * what the model wrote back) is refused unless include_content is set.
 */
describe.skipIf(!configured)("feedback", () => {
  let user: TestUser;
  const marker = `integration-${Date.now()}`;

  beforeAll(async () => {
    user = await createUser("feedback");
  });

  afterAll(async () => {
    await adminClient().from("feedback").delete().like("message", `${marker}%`);
    await removeUser(user);
  });

  it("a guest can send feedback", async () => {
    const { error } = await anonClient()
      .from("feedback")
      .insert({ kind: "general", category: "idea", message: `${marker} guest` });
    expect(error).toBeNull();
  });

  it("a signed-in user can send feedback", async () => {
    const { error } = await user.client
      .from("feedback")
      .insert({ kind: "prayer", rating: "helpful", message: `${marker} user` });
    expect(error).toBeNull();
  });

  it("nobody can read feedback back through the API", async () => {
    for (const client of [anonClient(), user.client]) {
      const { data } = await client.from("feedback").select("*").like("message", `${marker}%`);
      expect(data ?? []).toHaveLength(0);
    }
    const { data } = await adminClient().from("feedback").select("id").like("message", `${marker}%`);
    expect(data?.length).toBeGreaterThanOrEqual(2);
  });

  it("nobody can change or delete feedback through the API", async () => {
    await anonClient().from("feedback").update({ message: "changed" }).like("message", `${marker}%`);
    await user.client.from("feedback").delete().like("message", `${marker}%`);
    const { data } = await adminClient().from("feedback").select("message").like("message", `${marker}%`);
    expect(data?.length).toBeGreaterThanOrEqual(2);
    expect(data?.every((r) => r.message !== "changed")).toBe(true);
  });

  it("refuses content without the person's choice to share it", async () => {
    const { error } = await anonClient().from("feedback").insert({
      kind: "prayer",
      rating: "not_helpful",
      message: `${marker} no consent`,
      include_content: false,
      request_text: "something private",
    });
    expect(error).not.toBeNull();
  });

  it("accepts content when the person chose to share it", async () => {
    const { error } = await anonClient().from("feedback").insert({
      kind: "prayer",
      issues: ["missed-situation"],
      message: `${marker} consent`,
      include_content: true,
      request_text: "something shared",
      response_text: "Lord, be near.",
      scripture_refs: ["Psalm 34:18"],
    });
    expect(error).toBeNull();
  });

  it("refuses unknown issues and malformed general feedback", async () => {
    const anon = anonClient();
    const bad: Record<string, unknown>[] = [
      { kind: "prayer", issues: ["made-up"], message: `${marker} bad issue` },
      { kind: "general", message: `${marker} no category` },
      { kind: "general", category: "idea", rating: "helpful", message: `${marker} rated general` },
      { kind: "prayer" },
    ];
    for (const row of bad) {
      const { error } = await anon.from("feedback").insert(row);
      expect(error, JSON.stringify(row)).not.toBeNull();
    }
  });
});
