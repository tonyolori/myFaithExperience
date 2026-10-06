// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEEPSEEK_DEFAULT_BASE_URL,
  DEEPSEEK_DEFAULT_MODELS,
  THINKING_ALLOWANCE,
  createDeepSeekProvider,
} from "@/lib/ai/providers/deepseek";
import { deepseekCompletion, fakeTransport, json } from "../../fakes/fakeAiTransport";

const SECRET = "I lost my job on Tuesday and haven't told my wife";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("DeepSeek adapter: request body", () => {
  it("posts an OpenAI-style chat completion to DeepSeek with the system prompt first", async () => {
    const t = fakeTransport(() => json(200, deepseekCompletion("Amen.")));
    const provider = createDeepSeekProvider({ apiKey: "sk-test", fetch: t.fetch });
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
    expect(req.url).toBe(`${DEEPSEEK_DEFAULT_BASE_URL}/chat/completions`);
    expect(req.method).toBe("POST");
    expect(req.headers.authorization).toBe("Bearer sk-test");
    expect(req.body).toMatchObject({
      model: "deepseek-flash",
      max_tokens: 512,
      temperature: 0.7,
      stream: false,
      messages: [
        { role: "system", content: "SYSTEM" },
        { role: "user", content: "first" },
        { role: "assistant", content: "reply" },
        { role: "user", content: SECRET },
      ],
    });
    // The system prompt is the cache prefix: exactly one, at the head.
    const roles = (req.body.messages as Array<{ role: string }>).map((m) => m.role);
    expect(roles.filter((r) => r === "system")).toEqual(["system"]);
    expect(roles[0]).toBe("system");
  });

  it("runs the fast tier without thinking and leaves the quality tier on the server default", async () => {
    const t = fakeTransport(() => json(200, deepseekCompletion("ok")));
    const provider = createDeepSeekProvider({ apiKey: "sk-test", fetch: t.fetch });
    const args = { system: "S", messages: [{ role: "user" as const, content: "hi" }] };
    await provider.complete({ ...args, tier: "fast" });
    await provider.complete({ ...args, tier: "quality" });
    expect(t.calls[0].body.thinking).toEqual({ type: "disabled" });
    expect(t.calls[0].body.model).toBe(DEEPSEEK_DEFAULT_MODELS.fast);
    expect(t.calls[1].body.thinking).toBeUndefined();
    expect(t.calls[1].body.model).toBe(DEEPSEEK_DEFAULT_MODELS.quality);
  });

  it("adds room for reasoning on the quality tier, which counts against max_tokens", async () => {
    const t = fakeTransport(() => json(200, deepseekCompletion("ok")));
    const provider = createDeepSeekProvider({ apiKey: "sk-test", fetch: t.fetch });
    const args = { system: "S", messages: [{ role: "user" as const, content: "hi" }], maxTokens: 2048 };
    await provider.complete({ ...args, tier: "fast" });
    await provider.complete({ ...args, tier: "quality" });
    // fast: no thinking, so exactly what was asked for.
    expect(t.calls[0].body.max_tokens).toBe(2048);
    // quality: the answer budget, plus the reasoning allowance on top.
    expect(t.calls[1].body.max_tokens).toBe(2048 + THINKING_ALLOWANCE);
  });

  it("omits temperature when the caller did not set one and defaults max_tokens", async () => {
    const t = fakeTransport(() => json(200, deepseekCompletion("ok")));
    const provider = createDeepSeekProvider({ apiKey: "sk-test", fetch: t.fetch });
    await provider.complete({ system: "S", messages: [{ role: "user", content: "hi" }], tier: "fast" });
    expect(t.calls[0].body).not.toHaveProperty("temperature");
    expect(t.calls[0].body.max_tokens).toBe(1024);
  });

  it("uses the configured base URL and model overrides", async () => {
    const t = fakeTransport(() => json(200, deepseekCompletion("ok")));
    const provider = createDeepSeekProvider({
      apiKey: "sk-test",
      baseURL: "https://eu-proxy.example.com/v1",
      models: { fast: "deepseek-next-flash", quality: undefined },
      fetch: t.fetch,
    });
    expect(provider.models).toEqual({ fast: "deepseek-next-flash", quality: "deepseek-v4-pro" });
    await provider.complete({ system: "S", messages: [{ role: "user", content: "hi" }], tier: "fast" });
    expect(t.calls[0].url).toBe("https://eu-proxy.example.com/v1/chat/completions");
    expect(t.calls[0].body.model).toBe("deepseek-next-flash");
  });

  it("never uses the retired aliases by default", () => {
    for (const model of Object.values(DEEPSEEK_DEFAULT_MODELS)) {
      expect(["deepseek-chat", "deepseek-reasoner", "deepseek-v4-flash"]).not.toContain(model);
    }
  });
});

describe("DeepSeek adapter: response", () => {
  it("normalises choices[0].message.content and usage.prompt/completion_tokens", async () => {
    const t = fakeTransport(() =>
      json(
        200,
        deepseekCompletion("Lord, hear me.", {
          model: "deepseek-flash",
          usage: { prompt_tokens: 333, completion_tokens: 77, total_tokens: 410 },
        }),
      ),
    );
    const provider = createDeepSeekProvider({ apiKey: "sk-test", fetch: t.fetch });
    const result = await provider.complete({
      system: "S",
      messages: [{ role: "user", content: "hi" }],
      tier: "fast",
    });
    expect(result).toEqual({
      text: "Lord, hear me.",
      usage: { inputTokens: 333, outputTokens: 77 },
      provider: "deepseek",
      model: "deepseek-flash",
    });
  });
});

describe("DeepSeek adapter: no-logging guarantee", () => {
  it("ignores OPENAI_LOG=debug: nothing is written to the console", async () => {
    vi.stubEnv("OPENAI_LOG", "debug");
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => {}),
    );
    const t = fakeTransport(() => json(200, deepseekCompletion("ok")));
    const provider = createDeepSeekProvider({ apiKey: "sk-test", fetch: t.fetch });
    await provider.complete({ system: "S", messages: [{ role: "user", content: SECRET }], tier: "fast" });
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it("ignores OPENAI_API_KEY and OPENAI_BASE_URL from the environment", async () => {
    vi.stubEnv("OPENAI_API_KEY", "sk-wrong");
    vi.stubEnv("OPENAI_BASE_URL", "https://api.openai.com/v1");
    const t = fakeTransport(() => json(200, deepseekCompletion("ok")));
    const provider = createDeepSeekProvider({ apiKey: "sk-right", fetch: t.fetch });
    await provider.complete({ system: "S", messages: [{ role: "user", content: "hi" }], tier: "fast" });
    expect(t.calls[0].headers.authorization).toBe("Bearer sk-right");
    expect(t.calls[0].url.startsWith(DEEPSEEK_DEFAULT_BASE_URL)).toBe(true);
  });
});
