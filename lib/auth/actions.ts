"use client";

import { getSupabase } from "@/lib/supabase/client";
import { flushOutbox } from "@/lib/store/sync";
import { stopSync } from "@/lib/store/sync/scheduler";
import { wipeLocal } from "@/lib/store/local";
import { db } from "@/lib/store/db";

const NOT_AVAILABLE = "Signing in isn't available right now.";

function callbackUrl(next: string): string {
  const safe = next.startsWith("/") && !next.startsWith("//") ? next : "/journey";
  return `${window.location.origin}/auth/callback?next=${encodeURIComponent(safe)}`;
}

/** Send a magic link. No passwords anywhere. */
export async function signInWithEmail(
  email: string,
  next = "/journey",
): Promise<{ error: string | null }> {
  const supabase = getSupabase();
  if (!supabase) return { error: NOT_AVAILABLE };
  const { error } = await supabase.auth.signInWithOtp({
    email: email.trim(),
    options: { emailRedirectTo: callbackUrl(next), shouldCreateUser: true },
  });
  return { error: error ? friendly(error.message) : null };
}

export async function signInWithGoogle(
  next = "/journey",
): Promise<{ error: string | null }> {
  const supabase = getSupabase();
  if (!supabase) return { error: NOT_AVAILABLE };
  const { error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: callbackUrl(next) },
  });
  return { error: error ? friendly(error.message) : null };
}

/** How many local changes are still waiting to reach the server. */
export async function pendingChanges(): Promise<number> {
  try {
    return await db.outbox.count();
  } catch {
    return 0;
  }
}

/**
 * Sign out. Flushes what it can first, then wipes local data so a shared
 * device never carries one person's journey into the next sign-in, then
 * ends the session. A fresh guest id is created on the next visit.
 */
export async function signOut(): Promise<void> {
  stopSync();
  try {
    await flushOutbox();
  } catch {
    // Caller checks pendingChanges() beforehand and warns if needed.
  }
  await wipeLocal();
  const supabase = getSupabase();
  if (supabase) await supabase.auth.signOut();
}

function friendly(message: string): string {
  if (/rate limit|too many/i.test(message)) {
    return "Too many attempts for now — please try again in a few minutes.";
  }
  if (/invalid.*email/i.test(message)) return "That doesn't look like an email address.";
  return "Something went wrong sending the link. Please try again.";
}
