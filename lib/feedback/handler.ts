import { z } from "zod";
import { AI_KINDS, CATEGORIES, ISSUES, LIMITS, RATINGS } from "./options";
import { clientIp } from "@/lib/prayer/handler";
import type { FeedbackLimit } from "@/lib/server/ratelimit";
import { errorName, safeError } from "@/lib/server/safeLog";

const page = z.string().max(LIMITS.page).startsWith("/").optional();
const message = z.string().trim().max(LIMITS.message);

const GeneralFeedback = z.object({
  kind: z.literal("general"),
  category: z.enum(CATEGORIES.map((c) => c.slug) as [string, ...string[]]),
  message: message.min(1),
  page,
});

const AiFeedback = z
  .object({
    kind: z.enum(AI_KINDS),
    rating: z.enum(RATINGS).optional(),
    issues: z.array(z.string()).max(10).default([]),
    message: message.optional(),
    /** The person's explicit choice to share what they wrote and what came back. */
    includeContent: z.boolean().default(false),
    request: z.string().max(LIMITS.request).optional(),
    response: z.string().max(LIMITS.response).optional(),
    references: z.array(z.string().max(LIMITS.reference)).max(LIMITS.references).default([]),
    contentRef: z.string().max(LIMITS.contentRef).optional(),
    page,
  })
  .superRefine((value, ctx) => {
    const allowed = new Set<string>(ISSUES[value.kind].map((o) => o.slug));
    if (value.issues.some((slug) => !allowed.has(slug))) {
      ctx.addIssue({ code: "custom", message: "unknown issue", path: ["issues"] });
    }
    if (!value.rating && value.issues.length === 0 && !value.message) {
      ctx.addIssue({ code: "custom", message: "empty feedback" });
    }
  });

export const FeedbackRequest = z.union([GeneralFeedback, AiFeedback]);
export type FeedbackInput = z.input<typeof FeedbackRequest>;

/** One row of public.feedback, as the database names it. */
export interface FeedbackRow {
  kind: string;
  category: string | null;
  rating: string | null;
  issues: string[];
  message: string | null;
  include_content: boolean;
  request_text: string | null;
  response_text: string | null;
  scripture_refs: string[];
  content_ref: string | null;
  page: string | null;
}

export type FeedbackStore = (row: FeedbackRow) => Promise<void>;

export interface FeedbackDeps {
  /** null = not configured; the route then refuses (fails closed). */
  limits: FeedbackLimit | null;
  /** null = no database configured. */
  store: FeedbackStore | null;
}

export const FEEDBACK_MESSAGES = {
  badRequest: "Something in that feedback didn't come through. Please check it and try again.",
  rateLimited: "Thank you for all your feedback. Please try again in a little while.",
  unavailable: "Feedback isn't available right now. Please try again later.",
  failed: "We couldn't send your feedback just now. Please try again in a moment.",
} as const;

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...headers,
    },
  });
}

/**
 * Turns validated input into a row. Content (the request, the response and
 * its references) travels only when includeContent is true; otherwise it is
 * dropped here, whatever the client sent, and the database refuses it too.
 */
export function toRow(input: z.output<typeof FeedbackRequest>): FeedbackRow {
  const empty = (s: string | undefined) => (s && s.trim() ? s.trim() : null);
  if (input.kind === "general") {
    return {
      kind: "general",
      category: input.category,
      rating: null,
      issues: [],
      message: input.message,
      include_content: false,
      request_text: null,
      response_text: null,
      scripture_refs: [],
      content_ref: null,
      page: input.page ?? null,
    };
  }
  const share = input.includeContent;
  return {
    kind: input.kind,
    category: null,
    rating: input.rating ?? null,
    issues: [...new Set(input.issues)],
    message: empty(input.message),
    include_content: share,
    request_text: share ? empty(input.request) : null,
    response_text: share ? empty(input.response) : null,
    scripture_refs: share ? input.references : [],
    content_ref: input.contentRef ?? null,
    page: input.page ?? null,
  };
}

/**
 * POST /api/feedback. Like /api/prayer, nothing a person wrote is ever
 * logged: errors record the step and the error's class name only.
 */
export function createFeedbackHandler(deps: FeedbackDeps) {
  return async function POST(req: Request): Promise<Response> {
    let step = "parse";
    try {
      const raw = await req.json().catch(() => null);
      const parsed = FeedbackRequest.safeParse(raw);
      if (!parsed.success) return json(400, { error: FEEDBACK_MESSAGES.badRequest });

      step = "limits";
      if (!deps.limits || !deps.store) {
        safeError({
          route: "/api/feedback",
          event: deps.store ? "limits_unconfigured" : "store_unconfigured",
          step,
        });
        return json(503, { error: FEEDBACK_MESSAGES.unavailable });
      }
      const limit = await deps.limits.perIp(clientIp(req) ?? "unknown");
      if (!limit.success) {
        const retry = Math.max(1, Math.ceil((limit.reset - Date.now()) / 1000));
        return json(429, { error: FEEDBACK_MESSAGES.rateLimited }, { "retry-after": String(retry) });
      }

      step = "store";
      await deps.store(toRow(parsed.data));
      return json(201, { ok: true });
    } catch (err) {
      safeError({ route: "/api/feedback", event: "feedback_failed", step, errorName: errorName(err) });
      return json(502, { error: FEEDBACK_MESSAGES.failed });
    }
  };
}
