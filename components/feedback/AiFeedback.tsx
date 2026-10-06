"use client";

import { useId, useState } from "react";
import { IconThumbDown, IconThumbUp } from "@tabler/icons-react";
import { sendFeedback } from "@/lib/feedback/client";
import { AI_NOUN, ISSUES, LIMITS, type AiKind, type Rating } from "@/lib/feedback/options";

interface Props {
  kind: AiKind;
  /** What the person wrote to get this content, if anything. */
  request?: string;
  /** What the model wrote. */
  response: string;
  references?: string[];
  /** Which piece of content, when it has an id (a question slug). */
  contentRef?: string;
  page?: string;
}

type Stage = "ask" | "helpful" | "form" | "sent";

/**
 * Feedback on one piece of AI-written content. A quick rating first; a "not
 * quite right" opens a short form of specific issues. What the person wrote
 * and what came back are sent only if they switch that on — it starts off.
 */
export default function AiFeedback({ kind, request, response, references = [], contentRef, page }: Props) {
  const noun = AI_NOUN[kind];
  const [stage, setStage] = useState<Stage>("ask");
  const [rating, setRating] = useState<Rating | undefined>();
  const [issues, setIssues] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [share, setShare] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ids = useId();

  const base = { kind, contentRef, page } as const;

  const rateHelpful = async () => {
    setStage("helpful"); // optimistic: a thank-you shouldn't wait on the network
    const err = await sendFeedback({ ...base, rating: "helpful" });
    if (err) {
      setStage("ask");
      setError(err);
    }
  };

  const openForm = (r: Rating | undefined) => {
    setRating(r);
    setError(null);
    setStage("form");
  };

  const toggleIssue = (slug: string) =>
    setIssues((list) => (list.includes(slug) ? list.filter((s) => s !== slug) : [...list, slug]));

  const canSend = !sending && (Boolean(rating) || issues.length > 0 || message.trim().length > 0);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSend) return;
    setSending(true);
    setError(null);
    const err = await sendFeedback({
      ...base,
      rating,
      issues,
      message: message.trim() || undefined,
      includeContent: share,
      ...(share
        ? {
            request: request?.slice(0, LIMITS.request),
            response: response.slice(0, LIMITS.response),
            references: references.slice(0, LIMITS.references),
          }
        : {}),
    });
    setSending(false);
    if (err) setError(err);
    else setStage("sent");
  };

  if (stage === "sent") {
    return (
      <p role="status" className="text-sm text-warmgray">
        Thank you. Notes like this shape how {noun}s are written here.
      </p>
    );
  }

  if (stage === "ask" || stage === "helpful") {
    return (
      <div className="flex flex-wrap items-center gap-3 text-sm text-warmgray">
        {stage === "helpful" ? (
          <p role="status">
            Thank you &mdash; we&rsquo;re glad it helped.{" "}
            <button
              type="button"
              onClick={() => openForm(undefined)}
              className="cursor-pointer border-none bg-transparent p-0 text-lavender-ink underline-offset-2 hover:underline"
            >
              Add a note
            </button>
          </p>
        ) : (
          <>
            <span>Was this {noun} helpful?</span>
            <button
              type="button"
              onClick={rateHelpful}
              className="flex cursor-pointer items-center gap-1.5 rounded-xl hairline border-parchment bg-white px-3 py-1.5 text-warmgray hover:text-walnut"
            >
              <IconThumbUp size={16} aria-hidden />
              Helpful
            </button>
            <button
              type="button"
              onClick={() => openForm("not_helpful")}
              className="flex cursor-pointer items-center gap-1.5 rounded-xl hairline border-parchment bg-white px-3 py-1.5 text-warmgray hover:text-walnut"
            >
              <IconThumbDown size={16} aria-hidden />
              Not quite right
            </button>
          </>
        )}
        {error && (
          <p role="alert" className="w-full text-amber-ink">
            {error}
          </p>
        )}
      </div>
    );
  }

  const shareId = `${ids}-share`;
  const shareHelp = `${ids}-share-help`;
  return (
    <form
      onSubmit={submit}
      aria-label={`Feedback on this ${noun}`}
      className="flex flex-col gap-4 rounded-xl hairline border-parchment bg-linen p-5 text-[15px] text-walnut"
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-serif text-lg">
          {rating === "not_helpful" ? "What wasn’t right?" : `Tell us about this ${noun}`}
        </legend>
        {ISSUES[kind].map((issue) => (
          <label key={issue.slug} className="flex cursor-pointer items-start gap-2.5">
            <input
              type="checkbox"
              checked={issues.includes(issue.slug)}
              onChange={() => toggleIssue(issue.slug)}
              className="mt-1 accent-primary"
            />
            {issue.label}
          </label>
        ))}
      </fieldset>

      <label className="flex flex-col gap-1.5">
        <span>
          Anything else? <span className="text-warmgray">(optional)</span>
        </span>
        <textarea
          rows={3}
          maxLength={LIMITS.message}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="In your own words…"
          className="w-full resize-y rounded-xl hairline border-parchment bg-white px-4 py-3 text-walnut placeholder:text-warmgray"
        />
      </label>

      <div className="flex flex-col gap-2 rounded-xl hairline border-parchment bg-white p-4">
        <div className="flex items-center justify-between gap-4">
          <span id={shareId} className="font-medium">
            {request ? `Include what I wrote and the ${noun}` : `Include the ${noun}`}
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={share}
            aria-labelledby={shareId}
            aria-describedby={shareHelp}
            onClick={() => setShare((v) => !v)}
            className={`relative h-6 w-11 shrink-0 cursor-pointer rounded-full border-none transition-colors ${
              share ? "bg-primary" : "bg-parchment"
            }`}
          >
            <span
              aria-hidden
              className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${
                share ? "left-5.5" : "left-0.5"
              }`}
            />
          </button>
        </div>
        <p id={shareHelp} className="text-sm leading-relaxed text-warmgray">
          {share
            ? `We'll see ${request ? "your words and " : ""}the ${noun} exactly as they were, which is the quickest way for us to find what went wrong. They're kept with this feedback only, not with your name or account.`
            : `Off: we'll only see the boxes you tick and anything you write above. ${request ? "What you wrote" : `The ${noun}`} stays private.`}
        </p>
        {share && (
          <details className="text-sm text-warmgray">
            <summary className="cursor-pointer">See what will be sent</summary>
            <div className="mt-2 flex flex-col gap-2 rounded-xl bg-linen p-3 leading-relaxed">
              {request && (
                <p>
                  <strong className="font-medium text-walnut">You wrote:</strong> {request}
                </p>
              )}
              <p>
                <strong className="font-medium text-walnut">The {noun}:</strong> {response}
              </p>
              {references.length > 0 && <p>{references.join(" · ")}</p>}
            </div>
          </details>
        )}
      </div>

      <p className="text-sm leading-relaxed text-warmgray">
        Feedback is anonymous. Please leave out names or anything you&rsquo;d rather we didn&rsquo;t read.
      </p>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={!canSend}
          className={`rounded-xl border-none px-5 py-2.5 text-sm font-medium ${
            canSend
              ? "cursor-pointer bg-primary text-white hover:bg-primary-hover"
              : "cursor-not-allowed bg-parchment text-warmgray"
          }`}
        >
          {sending ? "Sending…" : "Send feedback"}
        </button>
        <button
          type="button"
          onClick={() => setStage("ask")}
          className="cursor-pointer border-none bg-transparent px-2 py-2 text-sm text-warmgray hover:text-walnut"
        >
          Cancel
        </button>
      </div>
      {error && (
        <p role="alert" className="text-amber-ink">
          {error}
        </p>
      )}
    </form>
  );
}
