"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { IconDevices } from "@tabler/icons-react";
import { useSession } from "@/lib/auth/session";
import { KV, kvGet, kvSet } from "@/lib/store/kv";
import { hasLocalData } from "@/lib/store/local";

/**
 * The single, dismissible nudge: shown to guests once they have something
 * worth keeping (a completed assessment or a first save). Dismissal is
 * remembered on the device. No modal, no interstitial, no gate.
 */
export default function SyncNudge() {
  const { status, available } = useSession();
  const [show, setShow] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!available || status !== "signed-out") {
      setShow(false);
      return;
    }
    (async () => {
      const dismissed = await kvGet(KV.nudgeDismissed);
      if (dismissed) return;
      const worth = await hasLocalData();
      if (!cancelled) setShow(worth);
    })();
    return () => {
      cancelled = true;
    };
  }, [status, available]);

  if (!show) return null;

  const dismiss = async () => {
    setShow(false); // optimistic
    await kvSet(KV.nudgeDismissed, "1");
  };

  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-4 rounded-xl hairline border-parchment bg-lavender px-6 py-5"
    >
      <IconDevices size={22} className="text-lavender-ink" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-[16px] text-walnut">Want this on your other devices?</p>
        <p className="mt-0.5 text-[15px] text-lavender-ink">
          Save your journey &mdash; free, one email.
        </p>
      </div>
      <div className="flex items-center gap-2">
        <Link
          href="/sign-in"
          className="rounded-xl bg-primary px-4 py-2.5 text-[15px] font-medium text-white hover:bg-primary-hover"
        >
          Save my journey
        </Link>
        <button
          type="button"
          onClick={() => void dismiss()}
          className="cursor-pointer rounded-xl border-none bg-transparent px-3 py-2.5 text-[15px] text-warmgray hover:text-walnut"
        >
          Not now
        </button>
      </div>
    </div>
  );
}
