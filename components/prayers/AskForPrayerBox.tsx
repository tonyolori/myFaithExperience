"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { IconBookmark, IconBookmarkFilled } from "@tabler/icons-react";
import Toast from "@/components/Toast";
import AiFeedback from "@/components/feedback/AiFeedback";
import CrisisResources from "./CrisisResources";
import Turnstile, { type TurnstileHandle } from "./Turnstile";
import { useToast } from "@/lib/state/toast";
import { getGuestId } from "@/lib/store/guest";
import * as generatedPrayers from "@/lib/store/generatedPrayers";
import { getSupabase } from "@/lib/supabase/client";

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";
const MAX = 1000;

interface Result {
  prayer: string;
  references: string[];
  showCrisisResources: boolean;
}

type Status = "idle" | "loading" | "done";

/**
 * "Want a prayer written for your situation?" — the one feature that needs
 * a server. What is typed here goes to /api/prayer and nowhere else; only a
 * prayer the person chooses to save is kept, and the request text never is.
 */
export default function AskForPrayerBox() {
  const enabled = Boolean(SITE_KEY);
  const [text, setText] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const turnstile = useRef<TurnstileHandle | null>(null);
  const showToast = useToast((s) => s.show);

  const canSubmit =
    enabled && status !== "loading" && text.trim().length > 0 && Boolean(token);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit || !token) return;
    setStatus("loading");
    setError(null);
    setResult(null);
    setSaved(false);
    try {
      const headers: Record<string, string> = { "content-type": "application/json" };
      const session = await getSupabase()?.auth.getSession();
      const accessToken = session?.data.session?.access_token;
      if (accessToken) headers.authorization = `Bearer ${accessToken}`;
      const clientId = accessToken ? undefined : (await getGuestId()) ?? undefined;

      const res = await fetch("/api/prayer", {
        method: "POST",
        headers,
        body: JSON.stringify({ text: text.trim(), turnstileToken: token, clientId }),
      });
      const body = (await res.json().catch(() => ({}))) as Partial<Result> & {
        error?: string;
      };
      if (!res.ok || !body.prayer) {
        setError(body.error ?? "We couldn't write a prayer just now. Please try again in a moment.");
        setStatus("idle");
      } else {
        setResult({
          prayer: body.prayer,
          references: body.references ?? [],
          showCrisisResources: Boolean(body.showCrisisResources),
        });
        setStatus("done");
      }
    } catch {
      setError("We couldn't reach the server. Check your connection and try again.");
      setStatus("idle");
    } finally {
      // Tokens are single-use.
      setToken(null);
      turnstile.current?.reset();
    }
  };

  const save = async () => {
    if (!result || saved) return;
    setSaved(true); // optimistic
    const row = await generatedPrayers.save({
      prayerText: result.prayer,
      scriptureRefs: result.references,
    });
    if (row) {
      showToast("Saved to your journey", { href: "/journey", label: "See it" });
    } else {
      setSaved(false);
    }
  };

  const reset = () => {
    setResult(null);
    setStatus("idle");
    setText("");
    setSaved(false);
    setError(null);
  };

  return (
    <section className="px-page py-[clamp(64px,9vw,104px)]">
      <div className="mx-auto max-w-[760px] rounded-xl hairline border-parchment bg-lavender p-[clamp(28px,4vw,48px)]">
        <h2 className="font-serif text-[clamp(26px,3.4vw,36px)] leading-[1.22] font-normal text-walnut">
          Want a prayer written for your situation?
        </h2>
        <p className="mt-3.5 text-[17px] leading-relaxed text-lavender-ink">
          Describe what you&rsquo;re going through and we&rsquo;ll create a
          personal prayer grounded in Scripture.
        </p>

        {status === "done" && result ? (
          <div className="mt-[26px] flex flex-col gap-5">
            <article className="rounded-xl hairline border-parchment bg-white p-[clamp(22px,3vw,32px)]">
              <p className="font-serif text-[clamp(18px,2.2vw,21px)] italic leading-[1.65] text-walnut">
                {result.prayer}
              </p>
              {result.references.length > 0 && (
                <p className="mt-5 text-[15px] text-amber-ink">
                  {result.references.join(" · ")}
                </p>
              )}
              <div className="mt-6 flex flex-wrap items-center gap-3 hairline-t border-parchment pt-5">
                <button
                  type="button"
                  onClick={save}
                  aria-pressed={saved}
                  className={`flex cursor-pointer items-center gap-2 rounded-xl hairline border-parchment bg-white px-3.5 py-2 text-sm ${
                    saved ? "text-lavender-ink" : "text-warmgray hover:text-walnut"
                  }`}
                >
                  {saved ? (
                    <IconBookmarkFilled size={17} aria-hidden />
                  ) : (
                    <IconBookmark size={17} aria-hidden />
                  )}
                  {saved ? "Saved" : "Save this prayer"}
                </button>
                <button
                  type="button"
                  onClick={reset}
                  className="cursor-pointer border-none bg-transparent px-2 py-2 text-sm text-warmgray hover:text-walnut"
                >
                  Write another
                </button>
                <span className="ml-auto text-sm text-warmgray">
                  Saved prayers live on{" "}
                  <Link href="/journey" className="text-lavender-ink">
                    My journey
                  </Link>
                  . What you wrote is not kept unless you choose to share it
                  in feedback.
                </span>
              </div>
              <div className="mt-5 hairline-t border-parchment pt-5">
                <AiFeedback
                  kind="prayer"
                  request={text.trim()}
                  response={result.prayer}
                  references={result.references}
                  page="/prayers"
                />
              </div>
            </article>
            {result.showCrisisResources && <CrisisResources />}
          </div>
        ) : (
          <form onSubmit={submit}>
            <label htmlFor="ask-prayer-text" className="sr-only">
              What&rsquo;s on your heart
            </label>
            <textarea
              id="ask-prayer-text"
              placeholder="Tell us what's on your heart..."
              rows={5}
              maxLength={MAX}
              value={text}
              onChange={(e) => setText(e.target.value)}
              disabled={!enabled || status === "loading"}
              aria-describedby="ask-prayer-note"
              className="mt-[26px] w-full resize-y rounded-xl hairline border-parchment bg-amber px-[22px] py-5 font-serif text-[17px] leading-relaxed text-walnut placeholder:text-warmgray disabled:cursor-not-allowed"
            />
            {enabled && (
              <div className="mt-4">
                <Turnstile
                  siteKey={SITE_KEY}
                  onToken={setToken}
                  onExpire={() => setToken(null)}
                  handleRef={turnstile}
                />
              </div>
            )}
            <div className="mt-5 flex flex-wrap items-center gap-[18px]">
              <button
                type="submit"
                disabled={!canSubmit}
                className={`rounded-xl border-none px-7 py-[15px] text-base font-medium ${
                  canSubmit
                    ? "cursor-pointer bg-primary text-white hover:bg-primary-hover"
                    : "cursor-not-allowed bg-linen text-warmgray"
                }`}
              >
                {status === "loading" ? "Writing…" : "Create my prayer"}
              </button>
              <span id="ask-prayer-note" className="text-[15px] text-warmgray">
                {enabled
                  ? "Only you will see what you write."
                  : "Coming soon — only you will see what you write."}
              </span>
              {enabled && text.length > MAX - 100 && (
                <span className="text-sm text-warmgray">
                  {MAX - text.length} characters left
                </span>
              )}
            </div>
            {error && (
              <p role="alert" className="mt-4 text-[15px] text-amber-ink">
                {error}
              </p>
            )}
          </form>
        )}
      </div>
      <Toast />
    </section>
  );
}
