import { z } from "zod";
import { clientIp } from "@/lib/prayer/handler";
import { detectCrisis } from "@/lib/prayer/crisis";
import type { FeedbackLimit } from "@/lib/server/ratelimit";
import { errorName, safeError } from "@/lib/server/safeLog";
import { QUESTION_LIMITS } from "./limits";

/**
 * POST /api/questions — a question someone chose to send from /ask, after
 * the published answers and notes their browser matched didn't fit.
 *
 * Stored only with the sender's explicit consent, which the database also
 * requires, and never with anything that identifies them. Like the prayer
 * and feedback routes, nothing anyone wrote is ever logged: errors record
 * the step and the error's class name only.
 */

export { QUESTION_LIMITS };

export const QuestionRequest = z.object({
  question: z.string().trim().min(QUESTION_LIMITS.min).max(QUESTION_LIMITS.max),
  /** The "store my question" box. Anything but true is refused. */
  consent: z.literal(true),
});
export type QuestionInput = z.input<typeof QuestionRequest>;

/** One row of public.question_requests, as the database names it. */
export interface QuestionRow {
  question: string;
  consent: true;
  crisis: boolean;
}

export type QuestionStore = (row: QuestionRow) => Promise<void>;

export interface QuestionDeps {
  /** null = not configured; the route then refuses (fails closed). */
  limits: FeedbackLimit | null;
  /** null = no database configured. */
  store: QuestionStore | null;
}

export const QUESTION_MESSAGES = {
  badRequest: `Please write your question in ${QUESTION_LIMITS.min} to ${QUESTION_LIMITS.max} characters, and tick the box to let us keep it.`,
  rateLimited: "Thank you for your questions. Please send the next one in a little while.",
  unavailable: "Sending questions isn't available right now. Please try again later.",
  failed: "We couldn't send your question just now. Please try again in a moment.",
} as const;

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}

export function toRow(input: z.output<typeof QuestionRequest>): QuestionRow {
  const question = input.question.replace(/\s+/g, " ");
  return { question, consent: true, crisis: detectCrisis(question).crisis };
}

export function createQuestionHandler(deps: QuestionDeps) {
  return async function POST(req: Request): Promise<Response> {
    let step = "parse";
    try {
      const raw = await req.json().catch(() => null);
      const parsed = QuestionRequest.safeParse(raw);
      if (!parsed.success) return json(400, { error: QUESTION_MESSAGES.badRequest });

      step = "limits";
      if (!deps.limits || !deps.store) {
        safeError({
          route: "/api/questions",
          event: deps.store ? "limits_unconfigured" : "store_unconfigured",
          step,
        });
        return json(503, { error: QUESTION_MESSAGES.unavailable });
      }
      const limit = await deps.limits.perIp(clientIp(req) ?? "unknown");
      if (!limit.success) {
        const retry = Math.max(1, Math.ceil((limit.reset - Date.now()) / 1000));
        return json(429, { error: QUESTION_MESSAGES.rateLimited }, { "retry-after": String(retry) });
      }

      step = "store";
      await deps.store(toRow(parsed.data));
      return json(201, { ok: true });
    } catch (err) {
      safeError({ route: "/api/questions", event: "question_failed", step, errorName: errorName(err) });
      return json(502, { error: QUESTION_MESSAGES.failed });
    }
  };
}
