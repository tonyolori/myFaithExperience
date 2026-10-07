import { createQuestionHandler } from "@/lib/questions/handler";
import { supabaseQuestionStore } from "@/lib/questions/store";
import { memoryQuestionLimit, upstashQuestionLimit } from "@/lib/server/ratelimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const isProduction = process.env.NODE_ENV === "production";

/**
 * Questions sent from /ask, anonymous and only with consent. Rate limited per
 * IP through the same Upstash database as /api/prayer; in production,
 * without Upstash, it refuses rather than run unlimited.
 */
export const POST = createQuestionHandler({
  limits: upstashQuestionLimit() ?? (isProduction ? null : memoryQuestionLimit()),
  store: supabaseQuestionStore(),
});
