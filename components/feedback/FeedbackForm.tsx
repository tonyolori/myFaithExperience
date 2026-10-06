"use client";

import { useState } from "react";
import Link from "next/link";
import { sendFeedback } from "@/lib/feedback/client";
import { CATEGORIES, LIMITS, type Category } from "@/lib/feedback/options";

/** General feedback about the site, from /feedback. */
export default function FeedbackForm() {
  const [category, setCategory] = useState<Category | null>(null);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSend = !sending && category !== null && message.trim().length > 0;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSend || !category) return;
    setSending(true);
    setError(null);
    const err = await sendFeedback({ kind: "general", category, message: message.trim() });
    setSending(false);
    if (err) setError(err);
    else setSent(true);
  };

  if (sent) {
    return (
      <div role="status" className="flex flex-col gap-3 text-[17px] leading-relaxed text-walnut">
        <p className="font-serif text-2xl">Thank you.</p>
        <p className="text-warmgray">
          We&rsquo;ve got your note. Feedback like this decides what we work on next.
        </p>
        <p className="flex flex-wrap gap-5 text-[15px]">
          <button
            type="button"
            onClick={() => {
              setSent(false);
              setMessage("");
              setCategory(null);
            }}
            className="cursor-pointer border-none bg-transparent p-0 text-sand-ink"
          >
            Send another
          </button>
          <Link href="/" className="text-sand-ink">
            Back to the home page
          </Link>
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-6 text-walnut">
      <fieldset>
        <legend className="mb-3 text-[15px] text-warmgray">What&rsquo;s it about?</legend>
        <div className="flex flex-wrap gap-2.5">
          {CATEGORIES.map((c) => {
            const selected = category === c.slug;
            return (
              <label
                key={c.slug}
                className={`cursor-pointer rounded-xl hairline border-parchment px-4 py-2 text-[15px] ${
                  selected ? "bg-sand-sel text-sand-ink" : "bg-white text-warmgray hover:text-walnut"
                }`}
              >
                <input
                  type="radio"
                  name="category"
                  value={c.slug}
                  checked={selected}
                  onChange={() => setCategory(c.slug)}
                  className="sr-only"
                />
                {c.label}
              </label>
            );
          })}
        </div>
      </fieldset>

      <label className="flex flex-col gap-2">
        <span className="text-[15px] text-warmgray">Your feedback</span>
        <textarea
          rows={6}
          maxLength={LIMITS.message}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="What's helping, what isn't, what you'd like to see…"
          className="w-full resize-y rounded-xl hairline border-parchment bg-white px-5 py-4 font-serif text-[17px] leading-relaxed text-walnut placeholder:text-warmgray"
        />
      </label>

      <p className="text-sm leading-relaxed text-warmgray">
        Feedback is anonymous: it isn&rsquo;t linked to your name, email or
        account, so we can&rsquo;t reply to it. Please leave out anything
        personal you&rsquo;d rather we didn&rsquo;t read.
      </p>

      <div className="flex flex-wrap items-center gap-4">
        <button
          type="submit"
          disabled={!canSend}
          className={`rounded-xl border-none px-7 py-[15px] text-base font-medium ${
            canSend
              ? "cursor-pointer bg-primary text-white hover:bg-primary-hover"
              : "cursor-not-allowed bg-linen text-warmgray"
          }`}
        >
          {sending ? "Sending…" : "Send feedback"}
        </button>
        {message.length > LIMITS.message - 200 && (
          <span className="text-sm text-warmgray">{LIMITS.message - message.length} characters left</span>
        )}
      </div>
      {error && (
        <p role="alert" className="text-[15px] text-amber-ink">
          {error}
        </p>
      )}
    </form>
  );
}
