"use client";

import { create } from "zustand";
import { getSupabase } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  configureRemote,
  getCachedProfile,
  mergeGuestIntoAccount,
} from "@/lib/store/sync";
import { supabaseRemote } from "@/lib/store/sync/remote";
import { startSync, stopSync } from "@/lib/store/sync/scheduler";

export interface SessionUser {
  id: string;
  email: string | null;
  /** Display name: profile first, then the identity provider's name. */
  name: string | null;
}

export type SessionStatus = "loading" | "signed-out" | "signed-in";

interface SessionState {
  status: SessionStatus;
  user: SessionUser | null;
  /** False when Supabase isn't configured — the app is guest-only. */
  available: boolean;
}

export const useSession = create<SessionState>(() => ({
  status: "loading",
  user: null,
  available: isSupabaseConfigured(),
}));

export function firstName(name: string | null | undefined): string | null {
  const first = name?.trim().split(/\s+/)[0];
  return first ? first : null;
}

export function initial(user: SessionUser | null): string {
  const source = user?.name?.trim() || user?.email?.trim() || "";
  return source ? source[0].toUpperCase() : "";
}

/** Re-read the cached profile so a freshly set display name shows up. */
export async function refreshDisplayName(): Promise<void> {
  const { user } = useSession.getState();
  if (!user) return;
  const profile = await getCachedProfile();
  if (profile?.displayName) {
    useSession.setState({ user: { ...user, name: profile.displayName } });
  }
}

let initialised = false;

/**
 * Subscribe to the Supabase session. On sign-in, merge the guest's local
 * data into the account (a no-op after the first time) and start the sync
 * scheduler; on sign-out, stop it. Returns an unsubscribe function.
 */
export function initAuth(): () => void {
  if (initialised) return () => {};
  initialised = true;

  const supabase = getSupabase();
  if (!supabase) {
    useSession.setState({ status: "signed-out", user: null, available: false });
    return () => {
      initialised = false;
    };
  }

  configureRemote(() => supabaseRemote(supabase));

  const {
    data: { subscription },
  } = supabase.auth.onAuthStateChange((event, session) => {
    const u = session?.user;
    if (!u) {
      useSession.setState({ status: "signed-out", user: null });
      stopSync();
      return;
    }
    const meta = (u.user_metadata ?? {}) as Record<string, unknown>;
    const providerName =
      (typeof meta.full_name === "string" && meta.full_name) ||
      (typeof meta.name === "string" && meta.name) ||
      null;
    useSession.setState({
      status: "signed-in",
      user: { id: u.id, email: u.email ?? null, name: providerName },
    });
    if (event === "INITIAL_SESSION" || event === "SIGNED_IN") {
      // Deferred: supabase-js holds its auth lock while this callback runs,
      // and the merge calls getSession(), which would wait on that lock.
      // Never block the UI on the network; failures retry via the scheduler.
      setTimeout(() => {
        void mergeGuestIntoAccount()
          .catch(() => {})
          .then(() => refreshDisplayName())
          .then(() => startSync());
      }, 0);
    }
  });

  return () => {
    subscription.unsubscribe();
    stopSync();
    initialised = false;
  };
}
