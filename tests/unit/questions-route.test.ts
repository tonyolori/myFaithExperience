import { afterEach, describe, expect, it, vi } from "vitest";
import {
  QUESTION_MESSAGES,
  type QuestionDeps,
  type QuestionRow,
  createQuestionHandler,
} from "@/lib/questions/handler";
import { QUESTIONS_PER_HOUR, memoryQuestionLimit } from "@/lib/server/ratelimit";

function request(body: unknown, ip = "10.0.0.1") {
  return new Request("http://localhost/api/questions", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify(body),
  });
}

function makeDeps(overrides: Partial<QuestionDeps> = {}) {
  const rows: QuestionRow[] = [];
  const deps: QuestionDeps = {
    limits: memoryQuestionLimit(),
    store: async (row) => {
      rows.push(row);
    },
    ...overrides,
  };
  return { deps, rows };
}

const SECRET = "my husband says I must convert before our wedding in Kano";

afterEach(() => vi.restoreAllMocks());

describe("POST /api/questions", () => {
  it("stores a question sent with consent, tidied, and nothing about who sent it", async () => {
    const { deps, rows } = makeDeps();
    const res = await createQuestionHandler(deps)(
      request({ question: "  Why do Muslims   go to Mecca?  ", consent: true, guestId: "abc", email: "x@y.z" }),
    );
    expect(res.status).toBe(201);
    expect(rows).toEqual([{ question: "Why do Muslims go to Mecca?", consent: true, crisis: false }]);
  });

  it("refuses a question without consent, and one too short or too long", async () => {
    const { deps, rows } = makeDeps();
    const handler = createQuestionHandler(deps);
    for (const body of [
      { question: "Why do Muslims go to Mecca?" },
      { question: "Why do Muslims go to Mecca?", consent: false },
      { question: "Why?", consent: true },
      { question: "x".repeat(501), consent: true },
    ]) {
      const res = await handler(request(body));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: QUESTION_MESSAGES.badRequest });
    }
    expect(rows).toHaveLength(0);
  });

  it("flags crisis language so the inbox can show it first", async () => {
    const { deps, rows } = makeDeps();
    await createQuestionHandler(deps)(request({ question: "Is it a sin that I want to die?", consent: true }));
    expect(rows[0].crisis).toBe(true);
  });

  it(`limits each IP to ${QUESTIONS_PER_HOUR} an hour`, async () => {
    const { deps } = makeDeps();
    const handler = createQuestionHandler(deps);
    for (let i = 0; i < QUESTIONS_PER_HOUR; i++) {
      expect((await handler(request({ question: `Question number ${i} here`, consent: true }))).status).toBe(201);
    }
    const res = await handler(request({ question: "One question too many", consent: true }));
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBeTruthy();
    expect((await handler(request({ question: "From somewhere else", consent: true }, "10.0.0.2"))).status).toBe(201);
  });

  it("fails closed without a rate limiter or a database", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const deps of [makeDeps({ limits: null }).deps, makeDeps({ store: null }).deps]) {
      const res = await createQuestionHandler(deps)(request({ question: "Why do Muslims go to Mecca?", consent: true }));
      expect(res.status).toBe(503);
    }
    expect(quiet).toHaveBeenCalled();
  });

  it("never logs the question, even when the store fails", async () => {
    const lines: string[] = [];
    for (const method of ["log", "error", "warn", "info"] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        lines.push(args.map(String).join(" "));
      });
    }
    const { deps } = makeDeps({
      store: async () => {
        throw new Error(`insert failed: ${SECRET}`);
      },
    });
    const res = await createQuestionHandler(deps)(request({ question: SECRET, consent: true }));
    expect(res.status).toBe(502);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join("\n")).not.toContain("Kano");
  });
});
