"use client";

import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { IconBrandGoogle, IconMail } from "@tabler/icons-react";
import SiteNav from "@/components/SiteNav";
import SiteFooter from "@/components/SiteFooter";
import { signInWithEmail, signInWithGoogle } from "@/lib/auth/actions";
import { useSession } from "@/lib/auth/session";

const ERRORS: Record<string, string> = {
  link: "That sign-in link didn't work — it may have expired. Ask for a fresh one below.",
  unavailable: "Signing in isn't available right now. Everything still works on this device.",
};

export default function SignInView() {
  const params = useSearchParams();
  const next = params.get("next") ?? "/journey";
  const urlError = params.get("error");
  const { status, user, available } = useSession();

  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState<"email" | "google" | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(
    urlError ? (ERRORS[urlError] ?? ERRORS.link) : null,
  );

  const onEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || busy) return;
    setBusy("email");
    setError(null);
    const res = await signInWithEmail(email, next);
    setBusy(null);
    if (res.error) setError(res.error);
    else setSentTo(email.trim());
  };

  const onGoogle = async () => {
    if (busy) return;
    setBusy("google");
    setError(null);
    const res = await signInWithGoogle(next);
    if (res.error) {
      setBusy(null);
      setError(res.error);
    }
  };

  return (
    <>
      <SiteNav />
      <section className="bg-linen px-page py-[clamp(56px,8vw,96px)]">
        <div className="mx-auto max-w-[560px]">
          <h1 className="font-serif text-[clamp(30px,4.4vw,44px)] leading-[1.16] tracking-[-0.02em] font-normal">
            Save your journey.
          </h1>
          <p className="mt-4 text-[17px] leading-relaxed text-warmgray">
            Signing in keeps your reflection, saved prayers and books in step
            across your phone and laptop. Nothing is lost by not signing in
            &mdash; everything already works on this device and stays here.
          </p>

          {status === "signed-in" && user ? (
            <div className="mt-8 rounded-xl hairline border-parchment bg-sage p-7">
              <p className="text-[15px] text-sage-ink">
                You&rsquo;re signed in{user.email ? ` as ${user.email}` : ""}.
              </p>
              <Link
                href="/journey"
                className="mt-4 inline-block rounded-xl bg-primary px-6 py-3.5 text-[15px] font-medium text-white hover:bg-primary-hover"
              >
                Go to My journey
              </Link>
            </div>
          ) : !available ? (
            <div className="mt-8 rounded-xl hairline border-parchment bg-white p-7">
              <p className="text-[15px] text-warmgray">{ERRORS.unavailable}</p>
            </div>
          ) : sentTo ? (
            <div className="mt-8 rounded-xl hairline border-parchment bg-sage p-7">
              <IconMail size={22} className="text-sage-ink" aria-hidden />
              <h2 className="mt-3 font-serif text-[23px] font-normal">
                Check your inbox
              </h2>
              <p className="mt-2 text-[15px] leading-relaxed text-sage-ink">
                We&rsquo;ve sent a sign-in link to <strong>{sentTo}</strong>.
                Open it on any device and you&rsquo;ll be signed in there.
              </p>
              <button
                type="button"
                onClick={() => setSentTo(null)}
                className="mt-4 cursor-pointer border-none bg-transparent p-0 text-[15px] text-sage-ink"
              >
                Use a different email
              </button>
            </div>
          ) : (
            <div className="mt-8 flex flex-col gap-5">
              <form
                onSubmit={onEmail}
                className="rounded-xl hairline border-parchment bg-white p-7"
              >
                <label
                  htmlFor="sign-in-email"
                  className="block text-[15px] text-walnut"
                >
                  Email me a sign-in link
                </label>
                <p className="mt-1 text-sm text-warmgray">
                  No password to remember. One email, and you&rsquo;re in.
                </p>
                <div className="mt-4 flex flex-wrap gap-3">
                  <input
                    id="sign-in-email"
                    type="email"
                    required
                    autoComplete="email"
                    inputMode="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="min-w-0 flex-1 rounded-xl hairline border-parchment bg-linen px-4 py-3 text-[15px] text-walnut placeholder:text-warmgray"
                  />
                  <button
                    type="submit"
                    disabled={busy !== null}
                    className="cursor-pointer rounded-xl border-none bg-primary px-6 py-3 text-[15px] font-medium text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-linen disabled:text-warmgray"
                  >
                    {busy === "email" ? "Sending…" : "Send link"}
                  </button>
                </div>
              </form>

              <button
                type="button"
                onClick={onGoogle}
                disabled={busy !== null}
                className="flex cursor-pointer items-center justify-center gap-2.5 rounded-xl hairline border-parchment bg-white px-6 py-3.5 text-[15px] text-walnut hover:bg-linen disabled:cursor-not-allowed disabled:text-warmgray"
              >
                <IconBrandGoogle size={18} aria-hidden />
                {busy === "google" ? "Opening Google…" : "Continue with Google"}
              </button>

              {error && (
                <p role="alert" className="text-[15px] text-amber-ink">
                  {error}
                </p>
              )}

              <p className="text-sm leading-relaxed text-warmgray">
                We only use your email to sign you in and to send the link.
                Your assessment answers stay on this device unless you choose
                otherwise on your account page.
              </p>
            </div>
          )}
        </div>
      </section>
      <SiteFooter />
    </>
  );
}
