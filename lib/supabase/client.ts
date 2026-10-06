"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_ANON_KEY, SUPABASE_URL, isSupabaseConfigured } from "./env";
export type FaithExperienceSupabase = SupabaseClient;

let client: FaithExperienceSupabase | null = null;

/**
 * Browser Supabase client (anon key + the user's session). Returns null when
 * Supabase isn't configured, in which case every caller must carry on as a
 * guest — accounts are an upgrade, never a requirement.
 */
export function getSupabase(): FaithExperienceSupabase | null {
  if (!isSupabaseConfigured()) return null;
  if (!client) {
    client = createBrowserClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  }
  return client;
}
