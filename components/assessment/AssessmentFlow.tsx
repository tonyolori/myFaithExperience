"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  IconArrowNarrowRight,
  IconCheck,
  IconHeart,
  IconMoodSmile,
  IconUser,
} from "@tabler/icons-react";
import SiteNav from "@/components/SiteNav";
import SiteFooter from "@/components/SiteFooter";
import Toast from "@/components/Toast";
import OptionButton from "@/components/assessment/OptionButton";
import { AREAS, QUESTIONS } from "@/lib/assessment/questions";
import { isAnswered, useAssessmentFlow } from "@/lib/state/assessmentFlow";
import { useToast } from "@/lib/state/toast";

export default function AssessmentFlow() {
  const router = useRouter();
  const { hydrated, idx, answers, hydrate, pick, move, finish } =
    useAssessmentFlow();
  const showToast = useToast((s) => s.show);
  const [navigating, setNavigating] = useState(false);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  const q = QUESTIONS[idx];
  const answered = isAnswered(answers, idx);
  const answeredCount = QUESTIONS.filter((_, i) =>
    isAnswered(answers, i),
  ).length;
  const last = idx === QUESTIONS.length - 1;

  const onNext = useCallback(async () => {
    if (!answered || navigating) return;
    if (last) {
      setNavigating(true);
      await finish();
      router.push("/assessment/results");
    } else {
      move(1);
    }
  }, [answered, navigating, last, finish, router, move]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (e.key >= "1" && e.key <= "9") {
        const i = Number(e.key) - 1;
        if (i < QUESTIONS[useAssessmentFlow.getState().idx].options.length) {
          pick(i);
        }
      } else if (e.key === "Enter") {
        void onNext();
      } else if (e.altKey && e.key === "ArrowLeft") {
        move(-1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pick, move, onNext]);

  const saveAndFinishLater = (
    <button
      type="button"
      onClick={() =>
        showToast("Saved on this device — come back any time", {
          href: "/journey",
          label: "Go to My journey",
        })
      }
      className="cursor-pointer rounded-xl border-none bg-white px-3.5 py-2.5 text-[15px] text-warmgray hover:bg-linen hover:text-walnut"
    >
      Save and finish later
    </button>
  );

  const catDone = (cat: string) =>
    QUESTIONS.every(
      (qq, i) => qq.area !== cat || isAnswered(answers, i),
    );

  return (
    <>
      <SiteNav variant="assessment" actions={saveAndFinishLater} />

      <div className="sticky top-0 z-10 hairline-b border-parchment bg-white">
        <div className="mx-auto max-w-[860px] px-[clamp(20px,5vw,48px)] pt-[18px]">
          <div className="flex flex-wrap justify-center gap-[clamp(10px,3vw,34px)] text-[15px]">
            {AREAS.map((area) => {
              const active = area.id === q?.area;
              const done = !active && catDone(area.id);
              return (
                <span
                  key={area.id}
                  className={`flex items-center gap-[7px] border-b-2 pb-3 ${
                    active
                      ? "border-amber-ink text-amber-ink"
                      : done
                        ? "border-transparent text-sage-ink"
                        : "border-transparent text-warmgray"
                  }`}
                >
                  {done && <IconCheck size={15} aria-hidden />}
                  {area.ribbon}
                </span>
              );
            })}
          </div>
        </div>
        <div className="h-1 bg-sand">
          <div
            className="h-full bg-primary transition-[width] duration-[380ms] ease-in-out"
            style={{ width: `${(answeredCount / QUESTIONS.length) * 100}%` }}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={QUESTIONS.length}
            aria-valuenow={answeredCount}
            aria-label="Questions answered"
          />
        </div>
        <p className="mx-auto max-w-[860px] px-[clamp(20px,5vw,48px)] pt-2.5 pb-3 text-center text-sm text-warmgray">
          Question {idx + 1} of {QUESTIONS.length}
        </p>
      </div>

      <div aria-live="polite" className="sr-only">
        {hydrated && q
          ? `Question ${idx + 1} of ${QUESTIONS.length}: ${q.text}`
          : ""}
      </div>

      <section className="bg-linen px-[clamp(16px,5vw,72px)] py-[clamp(40px,6vw,72px)]">
        <div className="mx-auto flex max-h-[720px] max-w-[760px] flex-col rounded-xl hairline border-parchment bg-white p-[clamp(26px,4vw,48px)]">
          {!hydrated || !q ? (
            <p className="text-[15px] text-warmgray">Loading your questions…</p>
          ) : (
            <>
              <p className="text-sm text-amber-ink">
                {AREAS.find((a) => a.id === q.area)?.ribbon}
              </p>
              <h1 className="mt-3 font-serif text-[clamp(25px,3.4vw,35px)] leading-[1.26] font-normal">
                {q.text}
              </h1>
              <p className="mt-3 text-[15px] text-warmgray">
                {q.caption ??
                  (q.type === "multi"
                    ? "Select all that apply."
                    : "Choose whatever feels closest to true today.")}
              </p>

              <div
                className={`mt-[26px] flex min-h-0 flex-col gap-2.5 pr-0.5 ${
                  q.options.length >= 8 ? "overflow-y-auto" : ""
                }`}
              >
                {q.options.map((opt, i) => {
                  const sel =
                    q.type === "multi"
                      ? Array.isArray(answers[idx]) &&
                        (answers[idx] as number[]).includes(i)
                      : answers[idx] === i;
                  return (
                    <OptionButton
                      key={i}
                      type={q.type}
                      label={opt.label}
                      index={i}
                      selected={sel}
                      onClick={() => pick(i)}
                    />
                  );
                })}
              </div>

              <div className="mt-7 flex flex-wrap items-center justify-between gap-4 hairline-t border-parchment pt-6">
                <button
                  type="button"
                  onClick={() => move(-1)}
                  disabled={idx === 0}
                  className={`border-none bg-transparent py-2.5 text-[15px] ${
                    idx === 0
                      ? "cursor-default text-parchment"
                      : "cursor-pointer text-warmgray"
                  }`}
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={() => void onNext()}
                  disabled={!answered}
                  className={`flex items-center gap-2.5 rounded-xl hairline px-[30px] py-[15px] text-base font-medium transition-colors duration-150 ${
                    answered
                      ? "cursor-pointer border-amber-ink bg-primary text-white hover:bg-primary-hover"
                      : "cursor-not-allowed border-parchment bg-linen text-warmgray"
                  }`}
                >
                  {answered ? (last ? "See my reflection" : "Next") : "Continue"}
                  <IconArrowNarrowRight size={18} aria-hidden />
                </button>
              </div>
            </>
          )}
        </div>
        <p className="mx-auto mt-[22px] max-w-[34em] text-center text-[15px] text-warmgray">
          Nothing is timed and nothing is shared. You can go back and change
          any answer.
        </p>
      </section>

      <section className="bg-sand px-page py-[clamp(48px,7vw,76px)]">
        <div className="mx-auto grid max-w-[900px] grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-7 text-center">
          <div className="flex flex-col items-center gap-3">
            <IconHeart size={24} className="text-sand-ink" aria-hidden />
            <p className="text-[17px] text-walnut">Free forever</p>
          </div>
          <div className="flex flex-col items-center gap-3">
            <IconMoodSmile size={24} className="text-sage-ink" aria-hidden />
            <p className="text-[17px] text-walnut">No judgment</p>
          </div>
          <div className="flex flex-col items-center gap-3">
            <IconUser size={24} className="text-lavender-ink" aria-hidden />
            <p className="text-[17px] text-walnut">Personalized to you</p>
          </div>
        </div>
      </section>

      <SiteFooter />
      <Toast />
    </>
  );
}
