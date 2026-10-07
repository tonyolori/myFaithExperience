"use client";

import { useId, useMemo, useState } from "react";
import Link from "next/link";
import { IconArrowNarrowRight, IconDownload, IconNotes, IconSearch } from "@tabler/icons-react";
import CrisisResources from "@/components/prayers/CrisisResources";
import { type AskIndex, findMatches } from "@/lib/content/match";
import { detectCrisis } from "@/lib/prayer/crisis";
import { sendQuestion } from "@/lib/questions/client";
import { QUESTION_LIMITS } from "@/lib/questions/limits";

type Stage = "typing" | "searched" | "sending" | "sent";

/**
 * The ask box: type a question, see the answers and teaching notes that
 * already speak to it, and, if none do, choose to send it to be answered.
 *
 * Matching happens here in the browser against the index the page ships
 * with. Nothing typed leaves the device until "Send" is pressed with the
 * consent box ticked.
 */
export default function AskBox({ index }: { index: AskIndex }) {
  const [text, setText] = useState("");
  const [searched, setSearched] = useState("");
  const [stage, setStage] = useState<Stage>("typing");
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ids = useId();

  const matches = useMemo(() => (searched ? findMatches(searched, index) : null), [searched, index]);
  const crisis = useMemo(() => (searched ? detectCrisis(searched).crisis : false), [searched]);
  const trimmed = text.trim();
  const found = Boolean(matches && (matches.questions.length || matches.notes.length));
  const longEnough = searched.trim().length >= QUESTION_LIMITS.min;

  const search = (e: React.FormEvent) => {
    e.preventDefault();
    if (!trimmed) return;
    setSearched(trimmed);
    setStage("searched");
    setConsent(false);
    setError(null);
  };

  const send = async () => {
    if (!consent || stage === "sending") return;
    setStage("sending");
    setError(null);
    const err = await sendQuestion({ question: searched, consent: true });
    if (err) {
      setError(err);
      setStage("searched");
    } else {
      setStage("sent");
    }
  };

  const startAgain = () => {
    setText("");
    setSearched("");
    setStage("typing");
    setConsent(false);
    setError(null);
  };

  return (
    <div className="rounded-xl hairline border-parchment bg-white p-[clamp(20px,3vw,32px)]">
      <form onSubmit={search} className="flex flex-col gap-3">
        <label htmlFor={`${ids}-q`} className="font-serif text-[clamp(21px,2.6vw,25px)] text-walnut">
          What are you wondering about?
        </label>
        <textarea
          id={`${ids}-q`}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) search(e);
          }}
          rows={3}
          maxLength={QUESTION_LIMITS.max}
          placeholder="For example: my Muslim friend says Jesus didn’t die on the cross. What do I say?"
          className="w-full resize-y rounded-xl hairline border-parchment bg-linen px-4 py-3 text-[17px] leading-relaxed text-walnut placeholder:text-warmgray"
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[14px] text-warmgray">
            We&rsquo;ll look through what we&rsquo;ve already written. Nothing you type leaves
            your device unless you choose to send it.
          </p>
          <button
            type="submit"
            disabled={!trimmed}
            className="flex items-center gap-2 rounded-xl bg-primary px-5 py-[11px] text-[15px] font-medium text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:hairline disabled:border-parchment disabled:bg-linen disabled:text-warmgray"
          >
            <IconSearch size={17} aria-hidden />
            Find answers
          </button>
        </div>
      </form>

      <div role="status" aria-live="polite">
        {matches && stage !== "typing" && (
          <div className="mt-7 flex flex-col gap-7 hairline-t border-parchment pt-7">
            {crisis && (
              <div className="flex flex-col gap-3">
                <p className="text-[16px] leading-relaxed text-walnut">
                  If you&rsquo;re carrying something heavy right now, you don&rsquo;t have to carry
                  it alone. These lines are free and confidential.
                </p>
                <CrisisResources />
              </div>
            )}

            {matches.questions.length > 0 && (
              <section aria-labelledby={`${ids}-answers`}>
                <h2 id={`${ids}-answers`} className="font-serif text-[21px] font-normal text-walnut">
                  Answers that may help
                </h2>
                <ul className="mt-3 flex flex-col gap-3">
                  {matches.questions.map(({ item }) => (
                    <li key={item.slug}>
                      <Link
                        href={`/ask/${item.slug}`}
                        className="flex items-start justify-between gap-4 rounded-xl hairline border-parchment bg-lavender px-5 py-4 hover:bg-lavender-sel"
                      >
                        <span>
                          <span className="block font-serif text-[19px] leading-snug text-walnut">{item.title}</span>
                          <span className="mt-1 block text-[15px] leading-relaxed text-warmgray">{item.excerpt}</span>
                        </span>
                        <IconArrowNarrowRight size={18} className="mt-1 shrink-0 text-lavender-ink" aria-hidden />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {matches.notes.length > 0 && (
              <section aria-labelledby={`${ids}-notes`}>
                <h2 id={`${ids}-notes`} className="font-serif text-[21px] font-normal text-walnut">
                  From our teaching
                </h2>
                <ul className="mt-3 flex flex-col gap-3">
                  {matches.notes.map(({ item }) => (
                    <li key={item.slug} className="rounded-xl hairline border-parchment bg-sage px-5 py-4">
                      <p className="text-[13px] text-sage-ink">{item.label}</p>
                      <p className="mt-1 font-serif text-[19px] leading-snug text-walnut">{item.title}</p>
                      {item.summary && <p className="mt-1 text-[15px] leading-relaxed text-warmgray">{item.summary}</p>}
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Link
                          href={`/notes/${item.slug}`}
                          className="flex items-center gap-1.5 rounded-xl hairline border-parchment bg-white px-3 py-1.5 text-[14px] text-sage-ink hover:text-walnut"
                        >
                          <IconNotes size={15} aria-hidden />
                          Read
                        </Link>
                        <a
                          href={`/notes/${item.slug}/download`}
                          download
                          className="flex items-center gap-1.5 rounded-xl hairline border-parchment bg-white px-3 py-1.5 text-[14px] text-warmgray hover:text-walnut"
                        >
                          <IconDownload size={15} aria-hidden />
                          Download
                        </a>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {stage === "sent" ? (
              <div className="rounded-xl bg-amber px-5 py-5">
                <p className="font-serif text-[21px] text-walnut">Thank you. Your question is with us.</p>
                <p className="mt-2 text-[15px] leading-relaxed text-warmgray">
                  Every answer here is written from Scripture and our teaching, then read and
                  checked by a person before it appears on this page, so it may take a little while.
                </p>
                <button
                  type="button"
                  onClick={startAgain}
                  className="mt-3 cursor-pointer border-none bg-transparent p-0 text-[15px] text-amber-ink"
                >
                  Ask something else
                </button>
              </div>
            ) : (
              <section aria-labelledby={`${ids}-send`} className="rounded-xl bg-linen px-5 py-5">
                <h2 id={`${ids}-send`} className="font-serif text-[21px] font-normal text-walnut">
                  {found ? "Not quite what you were asking?" : "We haven’t answered this yet."}
                </h2>
                {longEnough ? (
                  <>
                    <p className="mt-2 text-[15px] leading-relaxed text-warmgray">
                      Send it to us and we&rsquo;ll write an answer from Scripture and our teaching.
                      Please leave out names and anything that could identify you or someone else.
                    </p>
                    <blockquote className="mt-3 rounded-xl bg-white px-4 py-3 text-[16px] leading-relaxed text-walnut">
                      {searched}
                    </blockquote>
                    <label className="mt-4 flex cursor-pointer items-start gap-3 text-[15px] leading-relaxed text-walnut">
                      <input
                        type="checkbox"
                        checked={consent}
                        onChange={(e) => setConsent(e.target.checked)}
                        className="mt-1 h-4 w-4 shrink-0 accent-[var(--color-primary)]"
                      />
                      <span>
                        Keep my question so it can be answered. It&rsquo;s stored without my name or
                        anything about me, on Faith Experience&rsquo;s database in Ireland, in the EU.
                      </span>
                    </label>
                    {error && (
                      <p role="alert" className="mt-3 text-[15px] text-amber-ink">
                        {error}
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={send}
                      disabled={!consent || stage === "sending"}
                      className="mt-4 rounded-xl bg-primary px-5 py-[11px] text-[15px] font-medium text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:hairline disabled:border-parchment disabled:bg-white disabled:text-warmgray"
                    >
                      {stage === "sending" ? "Sending…" : "Send my question"}
                    </button>
                  </>
                ) : (
                  <p className="mt-2 text-[15px] leading-relaxed text-warmgray">
                    Write a little more and we can take it as a question to answer.
                  </p>
                )}
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
