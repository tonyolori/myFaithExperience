"use client";

import Link from "next/link";
import { initial, useSession } from "@/lib/auth/session";

/**
 * Nav slot: "Sign in" for guests; the initial avatar from the design for
 * signed-in users, linking to /account. Renders the guest state first so
 * the server HTML and the first client paint agree.
 */
export default function AuthMenu() {
  const { status, user, available } = useSession();
  if (!available) return null;
  if (status !== "signed-in" || !user) {
    return (
      <Link
        href="/sign-in"
        className="rounded-xl px-3.5 py-2.5 text-[15px] text-warmgray hover:bg-linen hover:text-walnut"
      >
        Sign in
      </Link>
    );
  }
  return (
    <Link
      href="/account"
      aria-label="Your account"
      title={user.name ?? user.email ?? "Your account"}
      className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-xl bg-sand font-serif text-base text-sand-ink"
    >
      {initial(user)}
    </Link>
  );
}
