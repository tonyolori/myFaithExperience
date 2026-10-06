import { createFeedbackHandler } from "@/lib/feedback/handler";
import { supabaseFeedbackStore } from "@/lib/feedback/store";
import { memoryFeedbackLimit, upstashFeedbackLimit } from "@/lib/server/ratelimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const isProduction = process.env.NODE_ENV === "production";

/**
 * Anonymous feedback, general or about a piece of AI-written content. Rate
 * limited per IP through the same Upstash database as /api/prayer; in
 * production, without Upstash, it refuses rather than run unlimited.
 */
export const POST = createFeedbackHandler({
  limits: upstashFeedbackLimit() ?? (isProduction ? null : memoryFeedbackLimit()),
  store: supabaseFeedbackStore(),
});
