// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
  AiConfigError,
  AiError,
  createComplete,
  providerFromEnv,
  withRetry,
  type Provider,
} from "@/lib/ai";

describe("providerFromEnv", () => {
  it("defaults to DeepSeek and builds it from the DEEPSEEK_* variables", () => {
    const p = providerFromEnv({ DEEPSEEK_API_KEY: "sk-d" });
    expect(p.name).toBe("deepseek");
    expect(p.models).toEqual({ fast: "deepseek-flash", quality: "deepseek-v4-pro" });
  });

  it("applies model overrides from the environment", () => {
    const p = providerFromEnv({
      AI_PROVIDER: "deepseek",
      DEEPSEEK_API_KEY: "sk-d",
      DEEPSEEK_MODEL_FAST: "deepseek-next",
      DEEPSEEK_MODEL_QUALITY: "",
    });
    expect(p.models).toEqual({ fast: "deepseek-next", quality: "deepseek-v4-pro" });
    const a = providerFromEnv({
      AI_PROVIDER: "anthropic",
      ANTHROPIC_API_KEY: "sk-a",
      ANTHROPIC_MODEL_QUALITY: "claude-sonnet-5",
    });
    expect(a.name).toBe("anthropic");
    expect(a.models).toEqual({ fast: "claude-haiku-4-5", quality: "claude-sonnet-5" });
  });

  it("switches provider on AI_PROVIDER alone", () => {
    const env = { DEEPSEEK_API_KEY: "sk-d", ANTHROPIC_API_KEY: "sk-a" };
    expect(providerFromEnv({ ...env, AI_PROVIDER: "deepseek" }).name).toBe("deepseek");
    expect(providerFromEnv({ ...env, AI_PROVIDER: "anthropic" }).name).toBe("anthropic");
    expect(providerFromEnv({ ...env, AI_PROVIDER: " Anthropic " }).name).toBe("anthropic");
  });

  it("fails with a message naming the missing key for the selected provider", () => {
    const d = () => providerFromEnv({ AI_PROVIDER: "deepseek", ANTHROPIC_API_KEY: "sk-a" });
    expect(d).toThrow(AiConfigError);
    expect(d).toThrow(/DEEPSEEK_API_KEY/);
    try {
      d();
    } catch (err) {
      expect((err as AiConfigError).variable).toBe("DEEPSEEK_API_KEY");
    }

    const a = () => providerFromEnv({ AI_PROVIDER: "anthropic", DEEPSEEK_API_KEY: "sk-d" });
    expect(a).toThrow(AiConfigError);
    expect(a).toThrow(/ANTHROPIC_API_KEY/);
  });

  it("rejects an unknown AI_PROVIDER value", () => {
    const bad = () => providerFromEnv({ AI_PROVIDER: "openai", DEEPSEEK_API_KEY: "x" });
    expect(bad).toThrow(AiConfigError);
    expect(bad).toThrow(/AI_PROVIDER must be one of deepseek, anthropic/);
  });
});

function failing(kinds: Array<AiError["kind"] | "ok">): Provider & { calls: number } {
  const provider = {
    name: "fake",
    models: { fast: "f", quality: "q" },
    calls: 0,
    async complete() {
      const kind = kinds[provider.calls++] ?? "ok";
      if (kind === "ok") {
        return { text: "ok", usage: { inputTokens: 1, outputTokens: 1 }, provider: "fake", model: "f" };
      }
      throw new AiError({ kind, provider: "fake", status: kind === "rate_limit" ? 429 : undefined });
    },
  };
  return provider;
}

const ARGS = { system: "s", messages: [{ role: "user" as const, content: "u" }], tier: "fast" as const };

describe("withRetry / createComplete", () => {
  it.each(["rate_limit", "timeout", "server"] as const)("retries a %s error with backoff", async (kind) => {
    const sleep = vi.fn<(ms: number) => Promise<void>>(async () => {});
    const p = failing([kind, kind, "ok"]);
    const result = await createComplete(p, { sleep, baseDelayMs: 100 })(ARGS);
    expect(result.text).toBe("ok");
    expect(p.calls).toBe(3);
    expect(sleep).toHaveBeenCalledTimes(2);
    const [first, second] = sleep.mock.calls.map(([ms]) => ms);
    expect(first).toBeGreaterThanOrEqual(100);
    expect(first).toBeLessThan(200);
    expect(second).toBeGreaterThanOrEqual(300);
    expect(second).toBeLessThan(400);
  });

  it("gives up after the configured number of retries and rethrows the last error", async () => {
    const sleep = vi.fn(async () => {});
    const p = failing(["server", "server", "server", "ok"]);
    await expect(createComplete(p, { sleep, retries: 2 })(ARGS)).rejects.toMatchObject({ kind: "server" });
    expect(p.calls).toBe(3);
  });

  it.each(["invalid_request", "unknown"] as const)("never retries a %s error", async (kind) => {
    const sleep = vi.fn(async () => {});
    const p = failing([kind, "ok"]);
    await expect(createComplete(p, { sleep })(ARGS)).rejects.toMatchObject({ kind });
    expect(p.calls).toBe(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("does not retry errors that are not AiErrors", async () => {
    const sleep = vi.fn(async () => {});
    let calls = 0;
    await expect(
      withRetry(async () => {
        calls++;
        throw new TypeError("bug");
      }, { sleep }),
    ).rejects.toThrow(TypeError);
    expect(calls).toBe(1);
  });
});
