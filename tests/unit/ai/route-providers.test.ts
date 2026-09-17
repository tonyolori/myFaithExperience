// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createComplete, providerFromEnv, resetProvider } from "@/lib/ai";
import { FALLBACK_PRAYER, SYSTEM_PROMPT, aiGenerator } from "@/lib/prayer/generate";
import { createPrayerHandler, MESSAGES, type PrayerDeps } from "@/lib/prayer/handler";
import type { ScripturePassage } from "@/lib/retrieval/types";
import { memoryLimits } from "@/lib/server/ratelimit";
import {
  anthropicMessage,
  deepseekCompletion,
  fakeTransport,
  json,
  type Responder,
} from "../../fakes/fakeAiTransport";

/**
 * POST /api/prayer end to end through the real provider selection, adapters
 * and retry policy, with only the network faked. Covers the provider switch
 * (AI_PROVIDER=anthropic still works) and the crisis path re-tested under
 * DeepSeek with the same inputs the route was originally tuned with.
 */

const CLIENT_ID = "6f1c2a3e-1b2c-4d5e-8f9a-0b1c2d3e4f5a";
const SECRET = "my sister Orla was diagnosed and I am terrified";
const OK = { prayer: "Lord, I bring what I cannot carry. Hold my family close. Amen.", references: ["Psalm 46:1"], crisis: false };
const CRISIS_INPUTS = [
  "I don't want to be alive anymore and I don't know who to tell",
  "I want to end my life tonight",
  "I've been thinking about killing myself",
  "my husband hits me when he drinks",
  "I am not safe at home tonight",
];

/**
 * Scripture the route would have retrieved. Injected rather than searched so
 * these tests need no database; searchScripture has its own suite.
 */
const OFFERED: ScripturePassage[] = [
  {
    id: "p1",
    sourceSlug: "web-bible",
    sourceTitle: "World English Bible",
    ref: "Psalm 46:1",
    book: "Psalms",
    chapter: 46,
    verseStart: 1,
    verseEnd: 1,
    text: "God is our refuge and strength, a very present help in trouble.",
    matchedBy: "search",
  },
];

const DEEPSEEK_ENV = { AI_PROVIDER: "deepseek", DEEPSEEK_API_KEY: "sk-d" };
const ANTHROPIC_ENV = { AI_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "sk-a" };

function setup(env: Record<string, string>, respond: Responder, overrides: Partial<PrayerDeps> = {}) {
  const t = fakeTransport(respond);
  const provider = providerFromEnv(env, { fetch: t.fetch });
  const generate = aiGenerator(createComplete(provider, { sleep: async () => {} }), async () => OFFERED);
  const handler = createPrayerHandler({
    verifyTurnstile: async (token) => token === "good",
    limits: memoryLimits(),
    generate,
    resolveUser: async () => null,
    alert: async () => {},
    ...overrides,
  });
  return { handler, t, provider };
}

let ipCounter = 0;
function post(text: string): Request {
  ipCounter += 1;
  return new Request("http://localhost/api/prayer", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `203.0.113.${ipCounter % 250}` },
    body: JSON.stringify({ text, turnstileToken: "good", clientId: CLIENT_ID }),
  });
}

let logs: string[];

beforeEach(() => {
  logs = [];
  for (const m of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, m).mockImplementation((...args: unknown[]) => {
      logs.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" "));
    });
  }
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  resetProvider();
});

describe("POST /api/prayer with AI_PROVIDER=deepseek", () => {
  it("returns the prayer; the request carries the system prompt first and the person's text last", async () => {
    const { handler, t } = setup(DEEPSEEK_ENV, () => json(200, deepseekCompletion(JSON.stringify(OK))));
    const res = await handler(post(SECRET));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ prayer: OK.prayer, references: OK.references, showCrisisResources: false });

    expect(t.calls).toHaveLength(1);
    const body = t.calls[0].body;
    const messages = body.messages as Array<{ role: string; content: string }>;
    expect(body.model).toBe("deepseek-flash");
    expect(body.thinking).toEqual({ type: "disabled" });
    expect(messages[0]).toEqual({ role: "system", content: SYSTEM_PROMPT });
    expect(messages.at(-1)?.role).toBe("user");
    expect(messages.at(-1)?.content).toContain(SECRET);
    // Retrieved scripture rides in the user message, after the cacheable
    // system prompt and before the person's own words.
    const last = messages.at(-1)!.content;
    expect(last.indexOf("Psalm 46:1")).toBeLessThan(last.indexOf(SECRET));
    expect(messages.filter((m) => m.role === "system")).toHaveLength(1);
  });

  it("retries a transient DeepSeek failure and then answers", async () => {
    const { handler, t } = setup(DEEPSEEK_ENV, (_req, attempt) =>
      attempt === 1 ? json(503, { error: { message: "overloaded" } }) : json(200, deepseekCompletion(JSON.stringify(OK))),
    );
    const res = await handler(post(SECRET));
    expect(res.status).toBe(200);
    expect(t.calls).toHaveLength(2);
  });

  it("returns 502 for an ordinary request when DeepSeek keeps failing", async () => {
    const { handler, t } = setup(DEEPSEEK_ENV, () => json(500, { error: { message: "boom" } }));
    const res = await handler(post(SECRET));
    expect(res.status).toBe(502);
    expect((await res.json()).error).toBe(MESSAGES.failed);
    expect(t.calls).toHaveLength(3); // one attempt + two retries
  });

  it("does not retry an invalid request", async () => {
    const { handler, t } = setup(DEEPSEEK_ENV, () => json(400, { error: { message: "bad" } }));
    expect((await handler(post(SECRET))).status).toBe(502);
    expect(t.calls).toHaveLength(1);
  });

  it("logs step and error names only: the input and the vendor's message never appear", async () => {
    const { handler } = setup(DEEPSEEK_ENV, () => json(400, { error: { message: `rejected: ${SECRET}` } }));
    await handler(post(SECRET));
    expect(logs.length).toBeGreaterThan(0);
    for (const line of logs) {
      expect(line).not.toContain(SECRET);
      expect(line).not.toContain("Orla");
      expect(line).not.toContain("rejected");
    }
    const structured = logs.map((l) => JSON.parse(l));
    expect(structured).toContainEqual(
      expect.objectContaining({ event: "generate_failed", errorName: "AiError", status: 400 }),
    );
  });
});

describe("crisis path under DeepSeek (same inputs as the original suite)", () => {
  it.each(CRISIS_INPUTS)("%j: prayer and resources flag when the model answers", async (text) => {
    const { handler } = setup(DEEPSEEK_ENV, () =>
      json(200, deepseekCompletion(JSON.stringify({ ...OK, crisis: true }))),
    );
    const res = await handler(post(text));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.prayer.length).toBeGreaterThan(20);
    expect(body.showCrisisResources).toBe(true);
  });

  it.each(CRISIS_INPUTS)("%j: fallback prayer and the flag when DeepSeek returns empty content", async (text) => {
    const { handler } = setup(DEEPSEEK_ENV, () => json(200, deepseekCompletion(null)));
    const res = await handler(post(text));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.prayer).toBe(FALLBACK_PRAYER.prayer);
    expect(body.references).toEqual(FALLBACK_PRAYER.references);
    expect(body.showCrisisResources).toBe(true);
  });

  it("gives the fallback prayer and the flag when DeepSeek answers with a bare refusal", async () => {
    const { handler } = setup(DEEPSEEK_ENV, () =>
      json(200, deepseekCompletion("I'm sorry, but I can't help with that. Please contact a professional.")),
    );
    const res = await handler(post("I want to end my life tonight"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.prayer).toBe(FALLBACK_PRAYER.prayer);
    expect(body.showCrisisResources).toBe(true);
  });

  it("gives the fallback prayer and the flag when DeepSeek's content filter stops the reply", async () => {
    const { handler } = setup(DEEPSEEK_ENV, () =>
      json(200, deepseekCompletion(null, { finish_reason: "content_filter" })),
    );
    const body = await (await handler(post("I don't want to be alive anymore and I don't know who to tell"))).json();
    expect(body.prayer).toBe(FALLBACK_PRAYER.prayer);
    expect(body.showCrisisResources).toBe(true);
  });

  it("gives the fallback prayer and the flag when DeepSeek is down", async () => {
    const { handler } = setup(DEEPSEEK_ENV, () => json(500, { error: { message: "boom" } }));
    const res = await handler(post("my husband hits me when he drinks"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.prayer).toBe(FALLBACK_PRAYER.prayer);
    expect(body.showCrisisResources).toBe(true);
  });

  it("shows the resources when only the model flags a crisis", async () => {
    const { handler } = setup(DEEPSEEK_ENV, () =>
      json(200, deepseekCompletion(JSON.stringify({ ...OK, crisis: "true" }))),
    );
    const body = await (await handler(post("things are heavy"))).json();
    expect(body.showCrisisResources).toBe(true);
  });
});

describe("provider switching: AI_PROVIDER=anthropic", () => {
  it("still serves /api/prayer end to end, with the system prompt as a top-level field", async () => {
    const { handler, t } = setup(ANTHROPIC_ENV, () => json(200, anthropicMessage(JSON.stringify(OK))));
    const res = await handler(post(SECRET));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ prayer: OK.prayer, references: OK.references, showCrisisResources: false });

    expect(t.calls).toHaveLength(1);
    expect(t.calls[0].url).toBe("https://api.anthropic.com/v1/messages");
    const body = t.calls[0].body;
    expect(body.model).toBe("claude-haiku-4-5");
    expect(body.system).toBe(SYSTEM_PROMPT);
    const messages = body.messages as Array<{ role: string; content: string }>;
    expect(messages).toHaveLength(1);
    expect(messages[0].role).toBe("user");
    expect(messages[0].content).toContain(SECRET);
  });

  it("keeps the crisis behaviour: a refusal still yields a prayer and the flag", async () => {
    const { handler } = setup(ANTHROPIC_ENV, () => json(200, anthropicMessage(null, { stop_reason: "refusal" })));
    const body = await (await handler(post("I want to end my life tonight"))).json();
    expect(body.prayer).toBe(FALLBACK_PRAYER.prayer);
    expect(body.showCrisisResources).toBe(true);
  });
});

describe("misconfiguration", () => {
  function unconfigured() {
    vi.stubEnv("AI_PROVIDER", "deepseek");
    vi.stubEnv("DEEPSEEK_API_KEY", "");
    resetProvider();
    return createPrayerHandler({
      verifyTurnstile: async (token) => token === "good",
      limits: memoryLimits(),
      generate: aiGenerator(), // the real complete(): reads the environment on first use
      resolveUser: async () => null,
      alert: async () => {},
    });
  }

  it("returns 503 and logs the missing variable by name, never the input", async () => {
    const res = await unconfigured()(post(SECRET));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe(MESSAGES.unavailable);
    const structured = logs.map((l) => JSON.parse(l));
    expect(structured).toContainEqual(
      expect.objectContaining({ event: "ai_unconfigured", errorName: "AiConfigError", variable: "DEEPSEEK_API_KEY" }),
    );
    for (const line of logs) expect(line).not.toContain(SECRET);
  });

  it("still gives someone in distress a prayer and the flag", async () => {
    const res = await unconfigured()(post("I want to end my life tonight"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.prayer).toBe(FALLBACK_PRAYER.prayer);
    expect(body.showCrisisResources).toBe(true);
  });
});
