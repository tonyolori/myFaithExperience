import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPrayerHandler, MESSAGES, type PrayerDeps } from "@/lib/prayer/handler";
import { detectCrisis } from "@/lib/prayer/crisis";
import { memoryLimits, PRAYERS_PER_HOUR } from "@/lib/server/ratelimit";
import type { GeneratedPrayer } from "@/lib/prayer/generate";

const SECRET_INPUT = "my sister Orla was diagnosed and I am terrified";
const CLIENT_ID = "6f1c2a3e-1b2c-4d5e-8f9a-0b1c2d3e4f5a";

const OK: GeneratedPrayer = {
  prayer: "Lord, I bring what I cannot carry. Hold my family close. Amen.",
  references: ["Psalm 46:1"],
  crisis: false,
};

function makeDeps(overrides: Partial<PrayerDeps> = {}): PrayerDeps {
  return {
    verifyTurnstile: async (token) => token === "good",
    limits: memoryLimits(),
    generate: async () => OK,
    resolveUser: async () => null,
    alert: async () => {},
    ...overrides,
  };
}

function request(
  body: unknown,
  headers: Record<string, string> = {},
): Request {
  return new Request("http://localhost/api/prayer", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const good = (text = SECRET_INPUT) => ({
  text,
  turnstileToken: "good",
  clientId: CLIENT_ID,
});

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
});

describe("POST /api/prayer", () => {
  it("happy path returns a prayer with references and no crisis flag", async () => {
    const handler = createPrayerHandler(makeDeps());
    const res = await handler(request(good()));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await res.json();
    expect(body).toEqual({
      prayer: OK.prayer,
      references: ["Psalm 46:1"],
      showCrisisResources: false,
    });
  });

  it("rejects a missing Turnstile token", async () => {
    const handler = createPrayerHandler(makeDeps());
    const res = await handler(request({ text: SECRET_INPUT, clientId: CLIENT_ID }));
    expect(res.status).toBe(400);
  });

  it("rejects an invalid Turnstile token", async () => {
    const handler = createPrayerHandler(makeDeps());
    const res = await handler(request({ ...good(), turnstileToken: "bad" }));
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe(MESSAGES.turnstile);
  });

  it("caps input at 1,000 characters and rejects empty text", async () => {
    const handler = createPrayerHandler(makeDeps());
    expect((await handler(request(good("x".repeat(1001))))).status).toBe(400);
    expect((await handler(request(good("   ")))).status).toBe(400);
    expect((await handler(request(good("x".repeat(1000))))).status).toBe(200);
  });

  it("returns 429 after the hourly threshold per guest id", async () => {
    const handler = createPrayerHandler(makeDeps());
    for (let i = 0; i < PRAYERS_PER_HOUR; i++) {
      const res = await handler(
        request(good(), { "x-forwarded-for": `10.0.0.${i}` }), // vary the IP: the guest id trips first
      );
      expect(res.status).toBe(200);
    }
    const res = await handler(request(good(), { "x-forwarded-for": "10.0.0.99" }));
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await res.json()).error).toBe(MESSAGES.rateLimited);
  });

  it("PRAYER_HOURLY_LIMIT overrides the hourly threshold", async () => {
    process.env.PRAYER_HOURLY_LIMIT = "2";
    try {
      const handler = createPrayerHandler(makeDeps());
      for (let i = 0; i < 2; i++) {
        const res = await handler(request(good(), { "x-forwarded-for": `10.0.1.${i}` }));
        expect(res.status).toBe(200);
      }
      const res = await handler(request(good(), { "x-forwarded-for": "10.0.1.99" }));
      expect(res.status).toBe(429);
    } finally {
      delete process.env.PRAYER_HOURLY_LIMIT;
    }
  });

  it("returns 429 after the hourly threshold per IP even with fresh guest ids", async () => {
    const handler = createPrayerHandler(makeDeps());
    for (let i = 0; i < PRAYERS_PER_HOUR; i++) {
      const res = await handler(
        request(
          { ...good(), clientId: `6f1c2a3e-1b2c-4d5e-8f9a-0b1c2d3e4f5${i}` },
          { "x-forwarded-for": "203.0.113.7" },
        ),
      );
      expect(res.status).toBe(200);
    }
    const res = await handler(
      request({ ...good(), clientId: "6f1c2a3e-1b2c-4d5e-8f9a-0b1c2d3e4f99" }, {
        "x-forwarded-for": "203.0.113.7",
      }),
    );
    expect(res.status).toBe(429);
  });

  it("enforces the global daily cap and alerts exactly once", async () => {
    process.env.PRAYER_DAILY_CAP = "2";
    const alert = vi.fn(async () => {});
    const handler = createPrayerHandler(makeDeps({ alert }));
    try {
      const ids = [
        "6f1c2a3e-1b2c-4d5e-8f9a-0b1c2d3e4f01",
        "6f1c2a3e-1b2c-4d5e-8f9a-0b1c2d3e4f02",
        "6f1c2a3e-1b2c-4d5e-8f9a-0b1c2d3e4f03",
        "6f1c2a3e-1b2c-4d5e-8f9a-0b1c2d3e4f04",
      ];
      const statuses: number[] = [];
      for (const [i, clientId] of ids.entries()) {
        const res = await handler(
          request({ ...good(), clientId }, { "x-forwarded-for": `198.51.100.${i}` }),
        );
        statuses.push(res.status);
      }
      expect(statuses).toEqual([200, 200, 503, 503]);
      expect(alert).toHaveBeenCalledTimes(1);
    } finally {
      delete process.env.PRAYER_DAILY_CAP;
    }
  });

  it("fails closed when no rate limiter is configured", async () => {
    const handler = createPrayerHandler(makeDeps({ limits: null }));
    const res = await handler(request(good()));
    expect(res.status).toBe(503);
  });

  it("crisis input returns both a prayer and the resources flag", async () => {
    const handler = createPrayerHandler(makeDeps());
    const res = await handler(
      request(good("I don't want to be alive anymore and I don't know who to tell")),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.prayer.length).toBeGreaterThan(20);
    expect(body.showCrisisResources).toBe(true);
  });

  it("honours the model's own crisis flag too", async () => {
    const handler = createPrayerHandler(
      makeDeps({ generate: async () => ({ ...OK, crisis: true }) }),
    );
    const body = await (await handler(request(good("things are heavy")))).json();
    expect(body.showCrisisResources).toBe(true);
  });

  it("never answers someone in distress with nothing, even if the model fails", async () => {
    const handler = createPrayerHandler(
      makeDeps({
        generate: async () => {
          throw new Error("upstream exploded");
        },
      }),
    );
    const res = await handler(request(good("I want to end my life tonight")));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.prayer.length).toBeGreaterThan(20);
    expect(body.showCrisisResources).toBe(true);
  });

  it("returns 502 for ordinary requests when the model fails", async () => {
    const handler = createPrayerHandler(
      makeDeps({
        generate: async () => {
          throw new Error("upstream exploded");
        },
      }),
    );
    const res = await handler(request(good()));
    expect(res.status).toBe(502);
    expect((await res.json()).error).toBe(MESSAGES.failed);
  });

  it("the request body appears in no log or error report", async () => {
    const boom = new Error(`model rejected: ${SECRET_INPUT}`);
    const handler = createPrayerHandler(
      makeDeps({
        generate: async () => {
          throw boom;
        },
        alert: async () => {
          throw new Error("alert down");
        },
      }),
    );
    await handler(request(good()));
    await handler(request(good("kill myself " + SECRET_INPUT)));
    await handler(request("{not json"));
    await handler(request({ ...good(), turnstileToken: "" }));

    expect(logs.length).toBeGreaterThan(0);
    for (const line of logs) {
      expect(line).not.toContain(SECRET_INPUT);
      expect(line).not.toContain("Orla");
      expect(line).not.toContain("kill myself");
      // Error *messages* are never logged either — only names and steps.
      expect(line).not.toContain("model rejected");
    }
    const structured = logs.map((l) => JSON.parse(l));
    expect(structured.some((l) => l.event === "generate_failed" && l.errorName === "Error")).toBe(true);
  });

  it("uses the signed-in user id (not the guest id) for rate limiting", async () => {
    const handler = createPrayerHandler(
      makeDeps({ resolveUser: async (bearer) => (bearer === "jwt" ? "user-1" : null) }),
    );
    for (let i = 0; i < PRAYERS_PER_HOUR; i++) {
      const res = await handler(
        request(
          { text: "hello", turnstileToken: "good" },
          { authorization: "Bearer jwt", "x-forwarded-for": `192.0.2.${i}` },
        ),
      );
      expect(res.status).toBe(200);
    }
    const res = await handler(
      request(
        { text: "hello", turnstileToken: "good" },
        { authorization: "Bearer jwt", "x-forwarded-for": "192.0.2.200" },
      ),
    );
    expect(res.status).toBe(429);
  });
});

describe("detectCrisis", () => {
  it.each([
    ["I've been thinking about killing myself", "self-harm"],
    ["some days I just want to die", "self-harm"],
    ["I keep cutting myself and hiding it", "self-harm"],
    ["my husband hits me when he drinks", "abuse"],
    ["I was sexually assaulted last year and can't pray", "abuse"],
    ["I am not safe at home tonight", "danger"],
    ["he is threatening to kill me", "danger"],
  ])("flags %j as %s", (text, category) => {
    const r = detectCrisis(text);
    expect(r.crisis).toBe(true);
    expect(r.categories).toContain(category);
  });

  it.each([
    "I'm anxious about a job interview on Friday",
    "my mother died last spring and grief comes in waves",
    "I feel far from God and don't know how to start again",
    "the exam is killing me, ha",
  ])("does not flag %j", (text) => {
    expect(detectCrisis(text).crisis).toBe(false);
  });
});
