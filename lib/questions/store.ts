import { createClient } from "@supabase/supabase-js";
import type { QuestionStore } from "./handler";
import { SUPABASE_ANON_KEY, SUPABASE_URL, isSupabaseConfigured } from "@/lib/supabase/env";

/**
 * Writes a sent question with the anon key. The anon role may insert three
 * columns of public.question_requests and nothing else, so the row is not
 * read back.
 */
export function supabaseQuestionStore(): QuestionStore | null {
  if (!isSupabaseConfigured()) return null;
  const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return async (row) => {
    const { error } = await client.from("question_requests").insert(row);
    if (error) throw Object.assign(new Error("question insert failed"), { name: "QuestionStoreError" });
  };
}
