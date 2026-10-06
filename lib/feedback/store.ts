import { createClient } from "@supabase/supabase-js";
import type { FeedbackStore } from "./handler";
import { SUPABASE_ANON_KEY, SUPABASE_URL, isSupabaseConfigured } from "@/lib/supabase/env";

/**
 * Writes feedback with the anon key. RLS lets anon INSERT into
 * public.feedback and nothing else, so the row is not read back.
 */
export function supabaseFeedbackStore(): FeedbackStore | null {
  if (!isSupabaseConfigured()) return null;
  const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return async (row) => {
    const { error } = await client.from("feedback").insert(row);
    if (error) throw Object.assign(new Error("feedback insert failed"), { name: "FeedbackStoreError" });
  };
}
