import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createFeedbackHandler,
  FEEDBACK_MESSAGES,
  type FeedbackDeps,
  type FeedbackRow,
} from "@/lib/feedback/handler";
import { ALL_ISSUES, CATEGORIES } from "@/lib/feedback/options";
import { FEEDBACK_PER_HOUR, memoryFeedbackLimit } from "@/lib/server/ratelimit";

function request(body: unknown, headers: Record<string, string> = {}) {
  return new Request("http://localhost/api/feedback", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "10.0.0.1", ...headers },
    body: JSON.stringify(body),
  });
}

function makeDeps(overrides: Partial<FeedbackDeps> = {}) {
  const rows: FeedbackRow[] = [];
  const deps: FeedbackDeps = {
    limits: memoryFeedbackLimit(),
    store: async (row) => {
      rows.push(row);
    },
    ...overrides,
  };
  return { deps, rows };
}

const SECRET = "my brother has been in hospital since june";

afterEach(() => vi.restoreAllMocks());

describe("POST /api/feedback", () => {
  it("stores general feedback", async () => {
    const { deps, rows } = makeDeps();
    const res = await createFeedbackHandler(deps)(
      request({ kind: "general", category: "idea", message: "  A daily verse, please  " }),
    );
    expect(res.status).toBe(201);
    expect(rows).toEqual([
      expect.objectContaining({ kind: "general", category: "idea", message: "A daily verse, please", include_content: false }),
    ]);
  });

  it("refuses general feedback without a category or a message", async () => {
    const { deps, rows } = makeDeps();
    const handler = createFeedbackHandler(deps);
    expect((await handler(request({ kind: "general", message: "hi" }))).status).toBe(400);
    expect((await handler(request({ kind: "general", category: "idea", message: "  " }))).status).toBe(400);
    expect(rows).toHaveLength(0);
  });

  it("stores a rating alone", async () => {
    const { deps, rows } = makeDeps();
    const res = await createFeedbackHandler(deps)(request({ kind: "prayer", rating: "helpful" }));
    expect(res.status).toBe(201);
    expect(rows[0]).toMatchObject({ kind: "prayer", rating: "helpful", issues: [], request_text: null });
  });

  it("drops what the person wrote, and the prayer, unless they chose to include them", async () => {
    const { deps, rows } = makeDeps();
    await createFeedbackHandler(deps)(
      request({
        kind: "prayer",
        rating: "not_helpful",
        issues: ["reference-wrong"],
        includeContent: false,
        request: SECRET,
        response: "Lord, be near.",
        references: ["Psalm 34:18"],
      }),
    );
    expect(rows[0]).toMatchObject({
      include_content: false,
      request_text: null,
      response_text: null,
      scripture_refs: [],
      issues: ["reference-wrong"],
    });
  });

  it("keeps them when the person switched sharing on", async () => {
    const { deps, rows } = makeDeps();
    await createFeedbackHandler(deps)(
      request({
        kind: "prayer",
        issues: ["missed-situation"],
        includeContent: true,
        request: SECRET,
        response: "Lord, be near.",
        references: ["Psalm 34:18"],
      }),
    );
    expect(rows[0]).toMatchObject({
      include_content: true,
      request_text: SECRET,
      response_text: "Lord, be near.",
      scripture_refs: ["Psalm 34:18"],
    });
  });

  it("refuses issues that don't belong to the kind, and empty feedback", async () => {
    const { deps, rows } = makeDeps();
    const handler = createFeedbackHandler(deps);
    expect((await handler(request({ kind: "prayer", issues: ["misquote"] }))).status).toBe(400);
    expect((await handler(request({ kind: "prayer", issues: ["made-up"] }))).status).toBe(400);
    expect((await handler(request({ kind: "prayer", message: "  " }))).status).toBe(400);
    expect((await handler(request({ kind: "answer", issues: ["misquote"] }))).status).toBe(201);
    expect(rows).toHaveLength(1);
  });

  it("refuses oversized fields", async () => {
    const { deps } = makeDeps();
    const res = await createFeedbackHandler(deps)(
      request({ kind: "prayer", rating: "helpful", includeContent: true, request: "x".repeat(1001) }),
    );
    expect(res.status).toBe(400);
  });

  it("rate limits per IP", async () => {
    const { deps } = makeDeps();
    const handler = createFeedbackHandler(deps);
    for (let i = 0; i < FEEDBACK_PER_HOUR; i++) {
      expect((await handler(request({ kind: "prayer", rating: "helpful" }))).status).toBe(201);
    }
    const res = await handler(request({ kind: "prayer", rating: "helpful" }));
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBeTruthy();
    expect((await res.json()).error).toBe(FEEDBACK_MESSAGES.rateLimited);
    const other = await handler(request({ kind: "prayer", rating: "helpful" }, { "x-forwarded-for": "10.0.0.2" }));
    expect(other.status).toBe(201);
  });

  it("fails closed without a rate limiter or a database", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const deps of [makeDeps({ limits: null }).deps, makeDeps({ store: null }).deps]) {
      const res = await createFeedbackHandler(deps)(request({ kind: "prayer", rating: "helpful" }));
      expect(res.status).toBe(503);
    }
    expect(quiet).toHaveBeenCalled();
  });

  it("never logs what was written, even when the store fails", async () => {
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
    const res = await createFeedbackHandler(deps)(
      request({ kind: "prayer", issues: ["tone"], message: SECRET, includeContent: true, request: SECRET, response: "x" }),
    );
    expect(res.status).toBe(502);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join("\n")).not.toContain("hospital");
  });
});

describe("feedback options and the database agree", () => {
  const sql = fs.readFileSync(
    path.resolve("supabase/migrations/20261006120000_feedback.sql"),
    "utf8",
  );

  it("every issue slug is allowed by the issues check constraint", () => {
    for (const slug of ALL_ISSUES) expect(sql).toContain(`'${slug}'`);
  });

  it("every category slug is allowed by the category check constraint", () => {
    const allowed = /category\s+text check \(category in \(([^)]*)\)\)/.exec(sql)?.[1] ?? "";
    for (const c of CATEGORIES) expect(allowed).toContain(`'${c.slug}'`);
  });
});
