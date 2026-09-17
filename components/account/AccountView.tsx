"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import SiteNav from "@/components/SiteNav";
import SiteFooter from "@/components/SiteFooter";
import Toast from "@/components/Toast";
import { pendingChanges, signOut } from "@/lib/auth/actions";
import { refreshDisplayName, useSession } from "@/lib/auth/session";
import { useToast } from "@/lib/state/toast";
import { deleteAccount, exportAccount, updateDisplayName } from "@/lib/account";
import { KV, kvGet } from "@/lib/store/kv";
import {
  flushOutbox,
  getCachedProfile,
  pullAll,
  setAnswersConsent,
} from "@/lib/store/sync";

function fmt(ms: number | null): string {
  if (!ms) return "never";
  return new Date(ms).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export default function AccountView() {
  const router = useRouter();
  const { status, user, available } = useSession();
  const showToast = useToast((s) => s.show);

  const [name, setName] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, setPending] = useState(0);
  const [lastSync, setLastSync] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const [profile, n, flushed, pulled] = await Promise.all([
      getCachedProfile(),
      pendingChanges(),
      kvGet(KV.lastFlushAt),
      kvGet(KV.lastPullAt),
    ]);
    setConsent(Boolean(profile?.consentFaithAnswersAt));
    setName(profile?.displayName ?? user?.name ?? "");
    setPending(n);
    setLastSync(Math.max(Number(flushed ?? 0), Number(pulled ?? 0)) || null);
  }, [user?.name]);

  useEffect(() => {
    if (status === "signed-in") void refresh();
  }, [status, refresh]);

  const run = async (label: string, fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(label);
    setError(null);
    try {
      await fn();
    } catch {
      setError("That didn't go through. Check your connection and try again.");
    } finally {
      setBusy(null);
      void refresh();
    }
  };

  if (status === "loading") {
    return (
      <Shell>
        <p className="text-[15px] text-warmgray">Loading your account…</p>
      </Shell>
    );
  }

  if (status !== "signed-in" || !user) {
    return (
      <Shell>
        <div className="rounded-xl hairline border-parchment bg-white p-7">
          <p className="text-[17px] leading-relaxed text-walnut">
            You&rsquo;re not signed in. Everything you&rsquo;ve done is saved
            on this device.
          </p>
          {available && (
            <Link
              href="/sign-in?next=/account"
              className="mt-5 inline-block rounded-xl bg-primary px-6 py-3.5 text-[15px] font-medium text-white hover:bg-primary-hover"
            >
              Save your journey
            </Link>
          )}
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="flex flex-col gap-6">
        {/* Who */}
        <section className="rounded-xl hairline border-parchment bg-white p-7">
          <p className="text-sm text-warmgray">Signed in as</p>
          <p className="mt-1 text-[17px] text-walnut">{user.email ?? user.id}</p>
          <form
            className="mt-5 flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void run("name", async () => {
                await updateDisplayName(name.trim());
                await refreshDisplayName();
                showToast("Name saved");
              });
            }}
          >
            <div className="min-w-0 flex-1">
              <label htmlFor="account-name" className="block text-sm text-warmgray">
                Your name, as My journey greets you
              </label>
              <input
                id="account-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={80}
                placeholder="Your first name"
                className="mt-1.5 w-full rounded-xl hairline border-parchment bg-linen px-4 py-3 text-[15px] text-walnut placeholder:text-warmgray"
              />
            </div>
            <button
              type="submit"
              disabled={busy !== null}
              className="cursor-pointer rounded-xl hairline border-parchment bg-white px-5 py-3 text-[15px] text-walnut hover:bg-linen disabled:cursor-not-allowed disabled:text-warmgray"
            >
              Save name
            </button>
          </form>
        </section>

        {/* Consent — special-category data, off by default */}
        <section className="rounded-xl hairline border-parchment bg-sand p-7">
          <h2 className="font-serif text-[23px] font-normal text-walnut">
            Your assessment answers
          </h2>
          <p className="mt-2 text-[15px] leading-relaxed text-sand-ink">
            Your scores, levels and focus areas sync to your account. The
            individual answers you gave &mdash; which describe your religious
            beliefs &mdash; stay on this device unless you tick the box below.
            You can untick it at any time and they are deleted from our
            servers straight away.
          </p>
          <label className="mt-5 flex cursor-pointer items-start gap-3 text-[16px] text-walnut">
            <input
              type="checkbox"
              checked={consent}
              disabled={busy !== null}
              onChange={(e) => {
                const next = e.target.checked;
                setConsent(next); // optimistic
                void run("consent", async () => {
                  await setAnswersConsent(next);
                  showToast(
                    next
                      ? "Your answers will now sync to your account"
                      : "Your answers have been removed from our servers",
                  );
                });
              }}
              className="mt-1 h-[18px] w-[18px] accent-[#A0722A]"
            />
            <span>
              Save my individual answers so I can see how I&rsquo;ve changed
              <span className="mt-1 block text-sm text-sand-ink">
                Also lets you continue an unfinished assessment on another
                device.
              </span>
            </span>
          </label>
        </section>

        {/* Sync status */}
        <section className="rounded-xl hairline border-parchment bg-white p-7">
          <h2 className="font-serif text-[23px] font-normal text-walnut">Sync</h2>
          <p className="mt-2 text-[15px] leading-relaxed text-warmgray">
            {pending === 0
              ? "Everything on this device is saved to your account."
              : `${pending} ${pending === 1 ? "change is" : "changes are"} waiting to sync.`}{" "}
            Last synced: {fmt(lastSync)}.
          </p>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() =>
              void run("sync", async () => {
                await flushOutbox();
                await pullAll();
                showToast("Up to date");
              })
            }
            className="mt-4 cursor-pointer rounded-xl hairline border-parchment bg-white px-5 py-3 text-[15px] text-walnut hover:bg-linen disabled:cursor-not-allowed disabled:text-warmgray"
          >
            {busy === "sync" ? "Syncing…" : "Sync now"}
          </button>
        </section>

        {/* Your data */}
        <section className="rounded-xl hairline border-parchment bg-white p-7">
          <h2 className="font-serif text-[23px] font-normal text-walnut">Your data</h2>
          <p className="mt-2 text-[15px] leading-relaxed text-warmgray">
            Download everything we hold about you as one JSON file, or delete
            your account and every row with it. Deleting also clears this
            device.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() =>
                void run("export", async () => {
                  await exportAccount();
                })
              }
              className="cursor-pointer rounded-xl hairline border-parchment bg-white px-5 py-3 text-[15px] text-walnut hover:bg-linen disabled:cursor-not-allowed disabled:text-warmgray"
            >
              {busy === "export" ? "Preparing…" : "Export my data"}
            </button>
            {!confirmDelete ? (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => setConfirmDelete(true)}
                className="cursor-pointer rounded-xl border-none bg-transparent px-3 py-3 text-[15px] text-warmgray hover:text-walnut"
              >
                Delete my account
              </button>
            ) : (
              <span className="flex flex-wrap items-center gap-3 rounded-xl bg-linen px-4 py-2.5 text-[15px] text-walnut">
                This removes everything, everywhere. Sure?
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() =>
                    void run("delete", async () => {
                      await deleteAccount();
                      router.push("/");
                    })
                  }
                  className="cursor-pointer rounded-xl border-none bg-primary px-4 py-2 text-[15px] font-medium text-white hover:bg-primary-hover"
                >
                  {busy === "delete" ? "Deleting…" : "Yes, delete everything"}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="cursor-pointer border-none bg-transparent p-0 text-[15px] text-warmgray"
                >
                  Keep it
                </button>
              </span>
            )}
          </div>
        </section>

        {/* Sign out */}
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl hairline border-parchment bg-white p-7">
          <p className="text-[15px] leading-relaxed text-warmgray">
            Signing out clears this device; your journey stays in your account.
            {pending > 0 &&
              ` ${pending} unsynced ${pending === 1 ? "change" : "changes"} would be lost — sync first.`}
          </p>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() =>
              void run("signout", async () => {
                await signOut();
                router.push("/");
              })
            }
            className="cursor-pointer rounded-xl hairline border-parchment bg-white px-5 py-3 text-[15px] text-walnut hover:bg-linen disabled:cursor-not-allowed disabled:text-warmgray"
          >
            Sign out
          </button>
        </section>

        {error && (
          <p role="alert" className="text-[15px] text-amber-ink">
            {error}
          </p>
        )}
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SiteNav />
      <section className="bg-linen px-page py-[clamp(48px,7vw,80px)]">
        <div className="mx-auto max-w-[680px]">
          <h1 className="font-serif text-[clamp(30px,4.4vw,44px)] leading-[1.16] tracking-[-0.02em] font-normal">
            Your account.
          </h1>
          <p className="mt-3 mb-8 text-[17px] leading-relaxed text-warmgray">
            What syncs, what stays on this device, and how to take it all with
            you.
          </p>
          {children}
        </div>
      </section>
      <SiteFooter />
      <Toast />
    </>
  );
}
