/**
 * Public Supabase configuration. Both values are safe in the browser: the
 * anon key can only do what Row-Level Security allows (see
 * supabase/migrations). The service-role key is never referenced anywhere
 * in the app.
 */
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_ANON_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

/** Accounts and sync are an upgrade: without these the app is guest-only. */
export function isSupabaseConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
}
