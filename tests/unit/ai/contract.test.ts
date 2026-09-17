// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createAnthropicProvider } from "@/lib/ai/providers/anthropic";
import { createDeepSeekProvider } from "@/lib/ai/providers/deepseek";
import { AiError, type CompleteArgs, type Provider } from "@/lib/ai/types";
import {
  anthropicMessage,
  deepseekCompletion,
  fakeTransport,
  json,
  type FakeTransport,
  type RecordedRequest,
} from "../../fakes/fakeAiTransport";

/**
 * The contract test: the same CompleteArgs go into every adapter and the
 * same CompleteResult shape comes out, the system prompt is honoured, usage
 * is populated, and vendor errors map to the same AiError kinds. This is
 * what keeps the provider swap real rather than theoretical.
 */

const SECRET = "my sister Orla was diagnosed and I am terrified";

const ARGS: CompleteArgs = {
  system: "You are a quiet, warm writer. Reply in plain prose.",
  messages: [{ role: "user", content: SECRET }],
  tier: "fast",
  maxTokens: 300,
  temperature: 0.4,
};

interface Vendor {
  name: string;
  make(transport: FakeTransport): Provider;
  ok(text: string): Response;
  error(status: number): Response;
  /** Where this vendor's request puts the system prompt. */
  systemOf(req: RecordedRequest): unknown;
  /** The user-visible messages, without any system entry. */
  messagesOf(req: RecordedRequest): Array<{ role: string; content: string }>;
}

const vendors: Vendor[] = [
  {
    name: "deepseek",
    make: (t) => createDeepSeekProvider({ apiKey: "sk-test", fetch: t.fetch, timeoutMs: 40 }),
    ok: (text) => json(200, deepseekCompletion(text)),
    error: (status) =>
      json(status, { error: { message: `upstream said no: ${SECRET}`, type: "x", code: null } }),
    systemOf: (req) => {
      const [head] = req.body.messages as Array<{ role: string; content: string }>;
      return head.role === "system" ? head.content : undefined;
    },
    messagesOf: (req) =>
      (req.body.messages as Array<{ role: string; content: string }>).filter((m) => m.role !== "system"),
  },
  {
    name: "anthropic",
    make: (t) => createAnthropicProvider({ apiKey: "sk-ant-test", fetch: t.fetch, timeoutMs: 40 }),
    ok: (text) => json(200, anthropicMessage(text)),
    error: (status) =>
      json(status, { type: "error", error: { type: "x", message: `upstream said no: ${SECRET}` } }),
    systemOf: (req) => req.body.system,
    messagesOf: (req) => req.body.messages as Array<{ role: string; content: string }>,
  },
];

describe.each(vendors)("contract: $name", (vendor) => {
  it("returns the shared CompleteResult shape", async () => {
    const t = fakeTransport(() => vendor.ok("Lord, hold her tonight. Amen."));
    const result = await vendor.make(t).complete(ARGS);
    expect(result).toEqual({
      text: "Lord, hold her tonight. Amen.",
      usage: { inputTokens: expect.any(Number), outputTokens: expect.any(Number) },
      provider: vendor.name,
      model: expect.any(String),
    });
    expect(Object.keys(result).sort()).toEqual(["model", "provider", "text", "usage"]);
  });

  it("populates usage from the vendor's counters", async () => {
    const t = fakeTransport(() => vendor.ok("ok"));
    const { usage } = await vendor.make(t).complete(ARGS);
    expect(usage.inputTokens).toBe(120);
    expect(usage.outputTokens).toBe(40);
  });

  it("honours the system prompt as a separate field, never as a user turn", async () => {
    const t = fakeTransport(() => vendor.ok("ok"));
    await vendor.make(t).complete(ARGS);
    expect(t.calls).toHaveLength(1);
    const [req] = t.calls;
    expect(vendor.systemOf(req)).toBe(ARGS.system);
    expect(vendor.messagesOf(req)).toEqual([{ role: "user", content: SECRET }]);
  });

  it("names the tier's model and reports the model that answered", async () => {
    const t = fakeTransport(() => vendor.ok("ok"));
    const provider = vendor.make(t);
    const result = await provider.complete(ARGS);
    expect(t.calls[0].body.model).toBe(provider.models.fast);
    expect(result.model).toBeTruthy();
    await provider.complete({ ...ARGS, tier: "quality" });
    expect(t.calls[1].body.model).toBe(provider.models.quality);
    expect(provider.models.quality).not.toBe(provider.models.fast);
  });

  it("returns empty text (not an error) when the vendor answers with no content", async () => {
    const t = fakeTransport(() =>
      vendor.name === "deepseek"
        ? json(200, deepseekCompletion(null))
        : json(200, anthropicMessage(null, { stop_reason: "refusal" })),
    );
    const result = await vendor.make(t).complete(ARGS);
    expect(result.text).toBe("");
  });

  it.each([
    [429, "rate_limit"],
    [400, "invalid_request"],
    [401, "invalid_request"],
    [402, "invalid_request"],
    [422, "invalid_request"],
    [500, "server"],
    [503, "server"],
    [529, "server"],
  ])("maps HTTP %i to kind %s", async (status, kind) => {
    const t = fakeTransport(() => vendor.error(status));
    const err = await vendor.make(t).complete(ARGS).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiError);
    const ai = err as AiError;
    expect(ai.kind).toBe(kind);
    expect(ai.status).toBe(status);
    expect(ai.provider).toBe(vendor.name);
    expect(ai.retryable).toBe(kind !== "invalid_request");
  });

  it("maps a request that never answers to kind timeout", async () => {
    const t = fakeTransport(() => "hang");
    const err = await vendor.make(t).complete(ARGS).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiError);
    expect((err as AiError).kind).toBe("timeout");
    expect((err as AiError).retryable).toBe(true);
  });

  it("keeps the vendor's error text (which may echo the request) out of the message", async () => {
    const t = fakeTransport(() => vendor.error(400));
    const err = (await vendor.make(t).complete(ARGS).catch((e: unknown) => e)) as AiError;
    expect(err.message).not.toContain(SECRET);
    expect(err.message).not.toContain("upstream said no");
    expect(String(err)).not.toContain(SECRET);
    expect(err.name).toBe("AiError");
  });

  it("does not retry inside the adapter: one request per call", async () => {
    const t = fakeTransport(() => vendor.error(500));
    await vendor.make(t).complete(ARGS).catch(() => {});
    expect(t.calls).toHaveLength(1);
  });
});
