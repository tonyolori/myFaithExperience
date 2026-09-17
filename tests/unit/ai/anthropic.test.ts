// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ANTHROPIC_DEFAULT_MODELS,
  acceptsTemperature,
  createAnthropicProvider,
} from "@/lib/ai/providers/anthropic";
import { anthropicMessage, fakeTransport, json } from "../../fakes/fakeAiTransport";

const SECRET = "I lost my job on Tuesday and haven't told my wife";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Anthropic adapter: request body", () => {
  it("posts to /v1/messages with a top-level system field and no system message", async () => {
    const t = fakeTransport(() => json(200, anthropicMessage("Amen.")));
    const provider = createAnthropicProvider({ apiKey: "sk-ant-test", fetch: t.fetch });
    await provider.complete({
      system: "SYSTEM",
      messages: [
        { role: "user", content: "first" },
        { role: "assistant", content: "reply" },
        { role: "user", content: SECRET },
      ],
      tier: "fast",
      maxTokens: 512,
      temperature: 0.7,
    });
    const [req] = t.calls;
    expect(req.url).toBe("https://api.anthropic.com/v1/messages");
    expect(req.method).toBe("POST");
    expect(req.headers["x-api-key"]).toBe("sk-ant-test");
    expect(req.body).toEqual({
      model: "claude-haiku-4-5",
      max_tokens: 512,
      temperature: 0.7,
      system: "SYSTEM",
      messages: [
        { role: "user", content: "first" },
        { role: "assistant", content: "reply" },
        { role: "user", content: SECRET },
      ],
    });
  });

  it("maps tiers to models and honours overrides", async () => {
    const t = fakeTransport(() => json(200, anthropicMessage("ok")));
    const provider = createAnthropicProvider({
      apiKey: "sk-ant-test",
      models: { quality: "claude-sonnet-5" },
      fetch: t.fetch,
    });
    expect(provider.models).toEqual({ fast: ANTHROPIC_DEFAULT_MODELS.fast, quality: "claude-sonnet-5" });
    const args = { system: "S", messages: [{ role: "user" as const, content: "hi" }] };
    await provider.complete({ ...args, tier: "fast" });
    await provider.complete({ ...args, tier: "quality" });
    expect(t.calls[0].body.model).toBe("claude-haiku-4-5");
    expect(t.calls[1].body.model).toBe("claude-sonnet-5");
  });

  it("drops temperature for models that reject sampling parameters", async () => {
    expect(acceptsTemperature("claude-haiku-4-5")).toBe(true);
    expect(acceptsTemperature("claude-sonnet-4-5")).toBe(true);
    expect(acceptsTemperature("claude-opus-4-6")).toBe(false);
    expect(acceptsTemperature("claude-sonnet-4-6")).toBe(false);
    expect(acceptsTemperature("claude-opus-5")).toBe(false);
    expect(acceptsTemperature("claude-sonnet-5")).toBe(false);
    expect(acceptsTemperature("claude-fable-5-1")).toBe(false);

    const t = fakeTransport(() => json(200, anthropicMessage("ok")));
    const provider = createAnthropicProvider({ apiKey: "sk-ant-test", fetch: t.fetch });
    const args = { system: "S", messages: [{ role: "user" as const, content: "hi" }], temperature: 0.3 };
    await provider.complete({ ...args, tier: "fast" });
    await provider.complete({ ...args, tier: "quality" });
    expect(t.calls[0].body.temperature).toBe(0.3);
    expect(t.calls[1].body).not.toHaveProperty("temperature");
  });
});

describe("Anthropic adapter: response", () => {
  it("joins text blocks and counts cached prompt tokens as input", async () => {
    const t = fakeTransport(() =>
      json(200, {
        ...anthropicMessage("ignored"),
        content: [
          { type: "text", text: "Lord, " },
          { type: "text", text: "hear me." },
        ],
        model: "claude-haiku-4-5",
        usage: {
          input_tokens: 20,
          output_tokens: 77,
          cache_creation_input_tokens: 300,
          cache_read_input_tokens: 13,
        },
      }),
    );
    const provider = createAnthropicProvider({ apiKey: "sk-ant-test", fetch: t.fetch });
    const result = await provider.complete({
      system: "S",
      messages: [{ role: "user", content: "hi" }],
      tier: "fast",
    });
    expect(result).toEqual({
      text: "Lord, hear me.",
      usage: { inputTokens: 333, outputTokens: 77 },
      provider: "anthropic",
      model: "claude-haiku-4-5",
    });
  });

  it("returns empty text for a refusal stop reason", async () => {
    const t = fakeTransport(() => json(200, anthropicMessage(null, { stop_reason: "refusal" })));
    const provider = createAnthropicProvider({ apiKey: "sk-ant-test", fetch: t.fetch });
    const result = await provider.complete({
      system: "S",
      messages: [{ role: "user", content: "hi" }],
      tier: "fast",
    });
    expect(result.text).toBe("");
  });
});

describe("Anthropic adapter: no-logging guarantee", () => {
  it("ignores ANTHROPIC_LOG=debug: nothing is written to the console", async () => {
    vi.stubEnv("ANTHROPIC_LOG", "debug");
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => {}),
    );
    const t = fakeTransport(() => json(200, anthropicMessage("ok")));
    const provider = createAnthropicProvider({ apiKey: "sk-ant-test", fetch: t.fetch });
    await provider.complete({ system: "S", messages: [{ role: "user", content: SECRET }], tier: "fast" });
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});
