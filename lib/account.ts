"use client";

import { getSupabase } from "@/lib/supabase/client";
import { supabaseRemote } from "@/lib/store/sync/remote";
import { flushOutbox } from "@/lib/store/sync";
import { stopSync } from "@/lib/store/sync/scheduler";
import { wipeLocal } from "@/lib/store/local";
import { KV, kvGet, kvSet } from "@/lib/store/kv";

function remote() {
  const supabase = getSupabase();
  if (!supabase) throw new Error("Sync is not available");
  return { supabase, remote: supabaseRemote(supabase) };
}

/** Everything the server holds, as one JSON download. Flushes first. */
export async function exportAccount(): Promise<void> {
  const { remote: r } = remote();
  try {
    await flushOutbox();
  } catch {
    // Export what the server has; the caller can retry later.
  }
  const data = await r.exportData();
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `myfaithexperience-export-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * Delete the account server-side (cascades through every table), wipe this
 * device, and end the session.
 */
export async function deleteAccount(): Promise<void> {
  const { supabase, remote: r } = remote();
  stopSync();
  await r.deleteAccount();
  await wipeLocal();
  await supabase.auth.signOut();
}

export async function updateDisplayName(name: string): Promise<void> {
  const { supabase, remote: r } = remote();
  const { data } = await supabase.auth.getSession();
  const userId = data.session?.user.id;
  if (!userId) throw new Error("Not signed in");
  const value = name || null;
  await r.updateProfile(userId, { display_name: value });
  const raw = await kvGet(KV.profile);
  const cached = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  await kvSet(KV.profile, JSON.stringify({ ...cached, displayName: value }));
}
