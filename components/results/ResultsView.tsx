"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import SiteNav from "@/components/SiteNav";
import SiteFooter from "@/components/SiteFooter";
import ProfileBars from "@/components/results/ProfileBars";
import FocusCard from "@/components/results/FocusCard";
import PrayerCard from "@/components/prayers/PrayerCard";
import SyncNudge from "@/components/auth/SyncNudge";
import { AREAS, QUESTION_COUNT } from "@/lib/assessment/questions";
import { resultFromRow } from "@/lib/store/derived";
import type { ScoreResult } from "@/lib/assessment/types";
import type { Prayer } from "@/lib/content/prayers";
import {
  FOCUS_CTA_HREF,
  doubtNote,
  focusCopy,
  recommendedTopics,
} from "@/lib/results/copy";
import { ACCENTS, accentAt, accentForScore } from "@/lib/ui/accents";
import * as assessmentStore from "@/lib/store/assessment";

type State =
  | { status: "loading" }
  | { status: "none" }
  | { status: "in-progress"; answered: number }
  | { status: "ready"; result: ScoreResult };

export default function ResultsView({
  prayers,
}: {
  prayers: Pick<Prayer, "slug" | "title" | "topics" | "reference" | "excerpt">[];
}) {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    (async () => {
      const done = await assessmentStore.latest();
      if (done) {
        setState({ status: "ready", result: resultFromRow(done) });
        return;
      }
      const open = await assessmentStore.inProgress();
      if (open) {
        setState({
          status: "in-progress",
          answered: Object.keys(open.answers).length,
        });
        return;
      }
      setState({ status: "none" });
    })();
  }, []);

  return (
    <>
      <SiteNav active="/assessment" />
      <section className="bg-linen px-page py-[clamp(48px,7vw,88px)]">
        <div className="mx-auto max-w-[860px]">
          {state.status === "loading" && (
            <p className="text-center text-[15px] text-warmgray">
              Gathering your reflection…
            </p>
          )}

          {state.status === "none" && (
            <div className="rounded-xl hairline border-parchment bg-white p-[clamp(24px,3.5vw,40px)] text-center">
              <h1 className="font-serif text-[clamp(26px,3.6vw,36px)] font-normal">
                No reflection yet
              </h1>
              <p className="mx-auto mt-3.5 max-w-[30em] text-[17px] leading-relaxed text-warmgray">
                Once you finish the assessment, this page will hold a picture
                of your season in words — not a grade.
              </p>
              <Link
                href="/assessment/start"
                className="mt-7 inline-block rounded-xl bg-primary px-7 py-[15px] font-medium text-white hover:bg-primary-hover"
              >
                Take the assessment
              </Link>
            </div>
          )}

          {state.status === "in-progress" && (
            <div className="rounded-xl hairline border-parchment bg-white p-[clamp(24px,3.5vw,40px)] text-center">
              <h1 className="font-serif text-[clamp(26px,3.6vw,36px)] font-normal">
                You&rsquo;re part of the way there
              </h1>
              <p className="mx-auto mt-3.5 max-w-[30em] text-[17px] leading-relaxed text-warmgray">
                Continue your assessment · {state.answered} of {QUESTION_COUNT}
              </p>
              <Link
                href="/assessment/start"
                className="mt-7 inline-block rounded-xl bg-primary px-7 py-[15px] font-medium text-white hover:bg-primary-hover"
              >
                Continue the assessment
              </Link>
            </div>
          )}

          {state.status === "ready" && (
            <Results result={state.result} prayers={prayers} />
          )}
        </div>
      </section>
      <SiteFooter />
    </>
  );
}

function Results({
  result,
  prayers,
}: {
  result: ScoreResult;
  prayers: Pick<Prayer, "slug" | "title" | "topics" | "reference" | "excerpt">[];
}) {
  const overallAccent = ACCENTS[accentForScore(result.overall)];
  const note = doubtNote(result.doubtFrequency);
  const topics = recommendedTopics(result.tags, result.focusAreas);
  const matched = topics
    .flatMap((t) => prayers.filter((p) => p.topics.includes(t)))
    .filter((p, i, arr) => arr.findIndex((x) => x.slug === p.slug) === i)
    .slice(0, 4);

  return (
    <>
      <div className="rounded-xl hairline border-parchment bg-white p-[clamp(24px,3.5vw,40px)]">
        <div className="flex flex-wrap items-center justify-between gap-4 hairline-b border-parchment pb-6">
          <div>
            <p className="text-sm text-warmgray">Your reflection</p>
            <h1 className="mt-1.5 font-serif text-[26px] font-normal">
              Where you are right now
            </h1>
          </div>
          <span
            className={`rounded-xl px-[18px] py-[9px] text-[15px] font-medium ${overallAccent.bg} ${overallAccent.ink}`}
          >
            {result.level}
          </span>
        </div>
        <div className="mt-2">
          <ProfileBars
            rows={AREAS.map((a) => ({
              label: a.label,
              score: result.areaScores[a.id],
              level: result.areaLevels[a.id],
            }))}
          />
        </div>
        {note && (
          <p className="mt-[22px] text-[15px] leading-relaxed text-warmgray">
            {note}
          </p>
        )}
        <p className="mt-2 text-[15px] leading-relaxed text-warmgray">
          Your results are private and help us recommend the right resources
          for you.
        </p>
      </div>

      <h2 className="mt-12 mb-5 font-serif text-[clamp(24px,3.2vw,32px)] font-normal">
        Where to focus next.
      </h2>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-5">
        {result.focusAreas.map((area) => {
          const c = focusCopy(area, result.tags);
          return (
            <FocusCard
              key={area}
              area={area}
              accent={c.accent}
              icon={c.icon}
              body={c.body}
              cta={c.cta}
              href={FOCUS_CTA_HREF[area]}
            />
          );
        })}
      </div>

      {matched.length > 0 && (
        <>
          <h2 className="mt-12 mb-5 font-serif text-[clamp(24px,3.2vw,32px)] font-normal">
            Prayers for this season.
          </h2>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(280px,1fr))] gap-6">
            {matched.map((p, i) => (
              <PrayerCard key={p.slug} prayer={p} accent={accentAt(i)} />
            ))}
          </div>
        </>
      )}

      <div className="mt-10">
        <SyncNudge />
      </div>

      <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
        <Link href="/journey" className="text-[15px] text-warmgray">
          See this on My journey
        </Link>
        <Link href="/assessment/start" className="text-[15px] text-warmgray">
          Retake assessment
        </Link>
      </div>
    </>
  );
}
