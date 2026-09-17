import { createClient } from "@supabase/supabase-js";
import { anthropicGenerator } from "@/lib/prayer/generate";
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

export const POST = createPrayerHandler({
  verifyTurnstile: createTurnstileVerifier(),
  limits,
  generate: anthropicGenerator(),
  resolveUser,
  alert: dailyCapAlert,
});
