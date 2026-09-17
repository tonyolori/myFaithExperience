import { createClient } from "@supabase/supabase-js";
import { aiGenerator } from "@/lib/prayer/generate";
import { createPrayerHandler } from "@/lib/prayer/handler";
import { dailyCapAlert } from "@/lib/server/alert";
import { memoryLimits, upstashLimits } from "@/lib/server/ratelimit";
import { createTurnstileVerifier } from "@/lib/server/turnstile";
import { SUPABASE_ANON_KEY, SUPABASE_URL, isSupabaseConfigured } from "@/lib/supabase/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const isProduction = process.env.NODE_ENV === "production";

/** Signed-in callers are rate limited by user id; verified with the anon key. */
async function resolveUser(bearer: string | null): Promise<string | null> {
  if (!bearer || !isSupabaseConfigured()) return null;
  try {
    const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data } = await client.auth.getUser(bearer);
    return data.user?.id ?? null;
  } catch {
    return null;
  }
}

const limits = upstashLimits() ?? (isProduction ? null : memoryLimits());

/**
 * Prayers come from whichever provider AI_PROVIDER names (see lib/ai and
 * docs/ai-providers.md). The provider is read from the environment on the
 * first request and kept for the life of the process.
 *
 * Before generating, aiGenerator() looks scripture up with searchScripture()
 * and passes the passages into the prompt, so the prayer cites verses that
 * exist and say what they are cited for. That lookup uses the anon key and
 * the one SECURITY DEFINER function the site can call; it sends derived
 * search terms rather than the person's message, and it is allowed to fail —
 * the prayer is then written without references rather than not at all.
 */
export const POST = createPrayerHandler({
  verifyTurnstile: createTurnstileVerifier(),
  limits,
  generate: aiGenerator(),
  resolveUser,
  alert: dailyCapAlert,
});
