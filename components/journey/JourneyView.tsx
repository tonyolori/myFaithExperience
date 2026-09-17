"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  IconCheck,
  IconCircle,
  IconMessageCircleQuestion,
} from "@tabler/icons-react";
import SiteNav from "@/components/SiteNav";
import SiteFooter from "@/components/SiteFooter";
import SyncNudge from "@/components/auth/SyncNudge";
import { firstName, useSession } from "@/lib/auth/session";
import ProfileBars from "@/components/results/ProfileBars";
import FocusCard from "@/components/results/FocusCard";
import { AREAS, QUESTION_COUNT } from "@/lib/assessment/questions";
import { resultFromRow } from "@/lib/store/derived";
import type { AreaId, ScoreResult } from "@/lib/assessment/types";
import type { Prayer } from "@/lib/content/prayers";
import { topicName } from "@/lib/content/topics";
import { FOCUS_CTA_HREF, focusCopy } from "@/lib/results/copy";
import { ACCENTS, accentAt, accentForScore, type Accent } from "@/lib/ui/accents";
import * as assessmentStore from "@/lib/store/assessment";
import * as bookmarkStore from "@/lib/store/bookmarks";
import * as bookStore from "@/lib/store/books";
import * as prayerStore from "@/lib/store/generatedPrayers";
import { thisWeek, type WeekDay } from "@/lib/store/activity";
import type { BookRow, GeneratedPrayerRow } from "@/lib/store/db";

export interface BookPick {
  slug: string;
  title: string;
  author: string;
  area: AreaId;
  reason: string;
  accent: Accent;
}

type PrayerLite = Pick<
  Prayer,
  "slug" | "title" | "topics" | "reference" | "excerpt"
>;

const COUNT_WORDS = [
  "No",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
];

export default function JourneyView({
  prayers,
  picks,
}: {
  prayers: PrayerLite[];
  picks: BookPick[];
}) {
  const [loaded, setLoaded] = useState(false);
  const [result, setResult] = useState<ScoreResult | null>(null);
  const [inProgress, setInProgress] = useState<number | null>(null);
  const [savedPrayers, setSavedPrayers] = useState<PrayerLite[]>([]);
  const [savedBooks, setSavedBooks] = useState<BookRow[]>([]);
  const [personal, setPersonal] = useState<GeneratedPrayerRow[]>([]);
  const [week, setWeek] = useState<WeekDay[]>([]);
  const user = useSession((s) => s.user);
  const name = firstName(user?.name);

  const refresh = useCallback(async () => {
    const [done, open, bookmarks, books, days, personalRows] = await Promise.all([
      assessmentStore.latest(),
      assessmentStore.inProgress(),
      bookmarkStore.list(),
      bookStore.listSaved(),
      thisWeek(),
      prayerStore.list(),
    ]);
    setResult(done ? resultFromRow(done) : null);
    setInProgress(open ? Object.keys(open.answers).length : null);
    const bySlug = new Map(prayers.map((p) => [p.slug, p]));
    setSavedPrayers(
      bookmarks
        .map((b) => bySlug.get(b.slug))
        .filter((p): p is PrayerLite => Boolean(p)),
    );
    setSavedBooks(books);
    setPersonal(personalRows);
    setWeek(days);
    setLoaded(true);
  }, [prayers]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const savedSlugs = new Set(savedBooks.map((b) => b.slug));
  const shownPicks = result
    ? [...picks].sort(
        (a, b) =>
          Number(result.focusAreas.includes(b.area)) -
          Number(result.focusAreas.includes(a.area)),
      )
    : picks;
  const reading = savedBooks.find((b) => !b.done) ?? null;
  const activeDays = week.filter((d) => d.active).length;

  return (
    <>
      <SiteNav active="/journey" />

      <section className="px-page pt-[clamp(48px,7vw,80px)] pb-[clamp(28px,4vw,40px)]">
        <div className="mx-auto max-w-[1180px]">
          <h1 className="font-serif text-[clamp(32px,4.6vw,50px)] leading-[1.16] tracking-[-0.02em] font-normal">
            Welcome back{name ? `, ${name}` : ""}.
          </h1>
          <p className="mt-4 text-[clamp(17px,2vw,19px)] leading-relaxed text-warmgray">
            Here&rsquo;s where you are in your journey.
          </p>
        </div>
      </section>

      <section className="px-page pb-[clamp(56px,8vw,96px)]">
        <div className="mx-auto flex max-w-[1180px] flex-wrap items-start gap-9">
          <div className="flex min-w-0 flex-[3_1_560px] flex-col gap-12">
            {/* Spiritual profile / empty states */}
            {!loaded ? (
              <div className="rounded-xl hairline border-parchment bg-linen p-[clamp(26px,3.5vw,40px)]">
                <p className="text-[15px] text-warmgray">
                  Loading your journey…
                </p>
              </div>
            ) : result ? (
              <div className="rounded-xl hairline border-parchment bg-linen p-[clamp(26px,3.5vw,40px)]">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <p className="text-sm text-warmgray">
                      Your spiritual profile
                    </p>
                    <h2 className="mt-1.5 font-serif text-[27px] font-normal">
                      Where you are right now
                    </h2>
                  </div>
                  <span
                    className={`rounded-xl px-[18px] py-[9px] text-[15px] font-medium ${ACCENTS[accentForScore(result.overall)].bg} ${ACCENTS[accentForScore(result.overall)].ink}`}
                  >
                    {result.level}
                  </span>
                </div>
                <div className="mt-6 hairline-t border-parchment">
                  <ProfileBars
                    trackClass="bg-white"
                    rows={AREAS.map((a) => ({
                      label: a.label,
                      score: result.areaScores[a.id],
                      level: result.areaLevels[a.id],
                    }))}
                  />
                </div>
                <div className="mt-4 flex justify-end">
                  <Link
                    href="/assessment/start"
                    className="text-[15px] text-warmgray hover:text-walnut"
                  >
                    Retake assessment
                  </Link>
                </div>
              </div>
            ) : inProgress !== null ? (
              <div className="rounded-xl hairline border-parchment bg-sage p-[clamp(26px,3.5vw,40px)]">
                <p className="text-sm text-sage-ink">
                  Continue where you left off
                </p>
                <h2 className="mt-2.5 font-serif text-[27px] font-normal">
                  Continue your assessment · {inProgress} of {QUESTION_COUNT}
                </h2>
                <p className="mt-3 text-base leading-relaxed text-sage-ink">
                  Your answers are saved on this device. Pick up right where
                  you stopped.
                </p>
                <Link
                  href="/assessment/start"
                  className="mt-6 inline-block rounded-xl bg-primary px-7 py-[15px] font-medium text-white hover:bg-primary-hover"
                >
                  Continue the assessment
                </Link>
              </div>
            ) : (
              <div className="rounded-xl hairline border-parchment bg-sage p-[clamp(26px,3.5vw,40px)]">
                <p className="text-sm text-sage-ink">Start here</p>
                <h2 className="mt-2.5 font-serif text-[27px] font-normal">
                  Take the assessment
                </h2>
                <p className="mt-3 max-w-[34em] text-base leading-relaxed text-sage-ink">
                  A gentle reflection on where your faith feels alive and
                  where it feels tired. Your spiritual profile will appear
                  here once you finish.
                </p>
                <Link
                  href="/assessment"
                  className="mt-6 inline-block rounded-xl bg-primary px-7 py-[15px] font-medium text-white hover:bg-primary-hover"
                >
                  Take the assessment
                </Link>
              </div>
            )}

            {loaded && <SyncNudge />}

            {/* Picked for you */}
            <div>
              <h2 className="mb-2 font-serif text-[clamp(25px,3.2vw,34px)] font-normal">
                Picked for you.
              </h2>
              <p className="mb-6 text-base text-warmgray">
                {result
                  ? "Chosen from the areas you're tending right now."
                  : "A few trusted starting points — finish the assessment for picks chosen for you."}
              </p>
              <div className="flex gap-5 overflow-x-auto px-0.5 pt-1 pb-4">
                {shownPicks.map((b) => {
                  const a = ACCENTS[b.accent];
                  const isSaved = savedSlugs.has(b.slug);
                  return (
                    <article
                      key={b.slug}
                      className={`flex flex-[0_0_238px] flex-col gap-3.5 rounded-xl hairline border-parchment ${a.bg} p-[22px]`}
                    >
                      <div className="flex h-[168px] flex-col justify-end gap-2 rounded-xl bg-white p-4">
                        <span
                          className={`block h-2.5 w-[46px] rounded-xl ${BAR_INK[b.accent]}`}
                        />
                        <span
                          className={`block h-1.5 w-[74px] rounded-xl ${a.bg}`}
                        />
                      </div>
                      <h3 className="font-serif text-[21px] leading-tight font-normal text-walnut">
                        {b.title}
                      </h3>
                      <p className={`text-[15px] ${a.ink}`}>{b.author}</p>
                      <p className="text-sm leading-normal text-warmgray">
                        {b.reason}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          if (isSaved) return;
                          setSavedBooks((s) => [
                            ...s,
                            {
                              slug: b.slug,
                              title: b.title,
                              author: b.author,
                              savedAt: Date.now(),
                              updatedAt: Date.now(),
                              done: false,
                              progress: 0,
                            },
                          ]); // optimistic
                          void bookStore
                            .save({
                              slug: b.slug,
                              title: b.title,
                              author: b.author,
                            })
                            .then(refresh);
                        }}
                        className={`mt-auto rounded-xl border-none px-4 py-[11px] text-sm font-medium ${
                          isSaved
                            ? "cursor-default bg-white text-sage-ink"
                            : "cursor-pointer bg-primary text-white hover:bg-primary-hover"
                        }`}
                      >
                        {isSaved ? "Saved to my list" : "Save to my list"}
                      </button>
                    </article>
                  );
                })}
              </div>
            </div>

            {/* Saved books */}
            <div>
              <h2 className="mb-5 font-serif text-[clamp(25px,3.2vw,34px)] font-normal">
                Your saved books.
              </h2>
              {savedBooks.length === 0 ? (
                <div className="rounded-xl hairline border-parchment p-7">
                  <p className="text-[15px] text-warmgray">
                    Books you save will appear here — try one from the picks
                    above.
                  </p>
                </div>
              ) : (
                <div className="overflow-hidden rounded-xl hairline border-parchment">
                  {savedBooks.map((b) => (
                    <div
                      key={b.slug}
                      className={`flex flex-wrap items-center gap-4 hairline-b border-parchment px-6 py-5 ${
                        b.done ? "bg-linen" : "bg-white"
                      }`}
                    >
                      <div className="min-w-0 flex-[1_1_200px]">
                        <p
                          className={`font-serif text-[19px] ${
                            b.done
                              ? "text-warmgray line-through"
                              : "text-walnut"
                          }`}
                        >
                          {b.title}
                        </p>
                        <p className="mt-[5px] text-[15px] text-warmgray">
                          {b.author}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSavedBooks((s) =>
                            s.map((x) =>
                              x.slug === b.slug ? { ...x, done: !x.done } : x,
                            ),
                          ); // optimistic
                          void bookStore.toggleDone(b.slug).then(refresh);
                        }}
                        className={`flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl hairline bg-sage px-4 py-[9px] text-sm text-sage-ink ${
                          b.done ? "border-sage-ink" : "border-parchment"
                        }`}
                      >
                        {b.done ? (
                          <IconCheck size={16} aria-hidden />
                        ) : (
                          <IconCircle size={16} aria-hidden />
                        )}
                        {b.done ? "Complete" : "Mark complete"}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSavedBooks((s) =>
                            s.filter((x) => x.slug !== b.slug),
                          ); // optimistic
                          void bookStore.remove(b.slug).then(refresh);
                        }}
                        className="cursor-pointer border-none bg-transparent text-[15px] text-warmgray hover:text-walnut"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Where to focus next */}
            {result && (
              <div className="rounded-xl hairline border-parchment bg-linen p-[clamp(26px,3.5vw,40px)]">
                <h2 className="mb-[22px] font-serif text-[clamp(24px,3.2vw,32px)] font-normal">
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
              </div>
            )}

            {/* Saved prayers */}
            <div>
              <h2 className="mb-5 font-serif text-[clamp(25px,3.2vw,34px)] font-normal">
                Your saved prayers.
              </h2>
              {savedPrayers.length === 0 ? (
                <div className="rounded-xl hairline border-parchment p-7">
                  <p className="text-[15px] text-warmgray">
                    Prayers you save will appear here.{" "}
                    <Link href="/prayers" className="text-amber-ink">
                      Find a prayer for where you are
                    </Link>
                    .
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-[18px]">
                  {savedPrayers.map((p, i) => {
                    const a = ACCENTS[accentAt(i)];
                    return (
                      <article
                        key={p.slug}
                        className={`flex flex-col gap-[11px] rounded-xl hairline border-parchment ${a.bg} p-[22px]`}
                      >
                        <span
                          className={`self-start rounded-xl bg-white px-[11px] py-[5px] text-[13px] ${a.ink}`}
                        >
                          {topicName(p.topics[0] ?? "")}
                        </span>
                        <h3 className="font-serif text-[19px] leading-snug font-normal text-walnut">
                          <Link href={`/prayers/${p.slug}`} className="text-walnut">
                            {p.title}
                          </Link>
                        </h3>
                        <p className="font-serif text-base italic leading-relaxed text-warmgray">
                          {p.excerpt}
                        </p>
                        <p className="text-[13px] text-amber-ink">
                          {p.reference}
                        </p>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
            {/* Personal prayers */}
            {personal.length > 0 && (
              <div>
                <h2 className="mb-5 font-serif text-[clamp(25px,3.2vw,34px)] font-normal">
                  Your personal prayers.
                </h2>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-[18px]">
                  {personal.map((p, i) => {
                    const a = ACCENTS[accentAt(i + 1)];
                    return (
                      <article
                        key={p.id}
                        className={`flex flex-col gap-[11px] rounded-xl hairline border-parchment ${a.bg} p-[22px]`}
                      >
                        <span
                          className={`self-start rounded-xl bg-white px-[11px] py-[5px] text-[13px] ${a.ink}`}
                        >
                          Written for you
                        </span>
                        <p className="font-serif text-base italic leading-relaxed text-walnut">
                          {p.prayerText}
                        </p>
                        {p.scriptureRefs.length > 0 && (
                          <p className="text-[13px] text-amber-ink">
                            {p.scriptureRefs.join(" · ")}
                          </p>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setPersonal((s) => s.filter((x) => x.id !== p.id)); // optimistic
                            void prayerStore.remove(p.id).then(refresh);
                          }}
                          className="self-start cursor-pointer border-none bg-transparent p-0 text-[13px] text-warmgray hover:text-walnut"
                        >
                          Remove
                        </button>
                      </article>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Aside */}
          <aside className="sticky top-6 flex min-w-0 flex-[1_1_280px] flex-col gap-5">
            <div className="rounded-xl hairline border-parchment p-[26px]">
              <p className="text-sm text-warmgray">This week</p>
              <h3 className="mt-[7px] font-serif text-[21px] font-normal">
                Days you showed up
              </h3>
              <div className="mt-5 flex gap-[9px]">
                {(week.length
                  ? week
                  : Array.from({ length: 7 }, (_, i) => ({
                      day: String(i),
                      key: String(i),
                      active: false,
                      isToday: false,
                    }))
                ).map((d) => (
                  <span
                    key={d.key}
                    title={d.day}
                    className={`block h-7 w-7 rounded-xl hairline ${
                      d.active
                        ? "border-amber-ink bg-primary"
                        : "border-parchment bg-white"
                    }`}
                  />
                ))}
              </div>
              <p className="mt-[18px] text-[15px] leading-relaxed text-warmgray">
                {activeDays === 0
                  ? "A quiet week so far. There's no streak to lose."
                  : `${COUNT_WORDS[activeDays]} quiet ${activeDays === 1 ? "day" : "days"} so far. There's no streak to lose.`}
              </p>
            </div>

            <div className="rounded-xl hairline border-parchment bg-lavender p-[26px]">
              <IconMessageCircleQuestion
                size={21}
                className="text-lavender-ink"
                aria-hidden
              />
              <h3 className="mt-3 font-serif text-[21px] font-normal">
                Ask a question
              </h3>
              <p className="mt-2 text-[15px] leading-relaxed text-lavender-ink">
                Anything you&rsquo;ve been carrying. Answers grounded in
                Scripture.
              </p>
              <Link
                href="/ask"
                className="mt-4 inline-block text-[15px] text-lavender-ink"
              >
                Start a question
              </Link>
            </div>

            {reading && (
              <div className="rounded-xl hairline border-parchment bg-sage p-[26px]">
                <p className="text-sm text-sage-ink">
                  Continue where you left off
                </p>
                <h3 className="mt-2.5 font-serif text-[21px] leading-snug font-normal">
                  {reading.title}
                </h3>
                <p className="mt-[7px] text-[15px] text-sage-ink">
                  {reading.author}
                  {reading.progress > 0 &&
                    ` · chapter ${Math.max(1, Math.round(reading.progress * 10))}`}
                </p>
                <div className="mt-[18px] h-2 overflow-hidden rounded-xl bg-white">
                  <span
                    className="block h-full rounded-xl bg-sage-ink"
                    style={{ width: `${Math.round(reading.progress * 100)}%` }}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next = Math.min(1, reading.progress + 0.1);
                    setSavedBooks((s) =>
                      s.map((x) =>
                        x.slug === reading.slug ? { ...x, progress: next } : x,
                      ),
                    ); // optimistic
                    void bookStore
                      .setProgress(
                        reading.slug,
                        next,
                        `chapter ${Math.round(next * 10)}`,
                      )
                      .then(refresh);
                  }}
                  className="mt-4 inline-block cursor-pointer border-none bg-transparent p-0 text-[15px] text-sage-ink"
                >
                  Mark a chapter read
                </button>
              </div>
            )}
          </aside>
        </div>
      </section>

      <SiteFooter />
    </>
  );
}

const BAR_INK: Record<Accent, string> = {
  sage: "bg-sage-ink",
  lavender: "bg-lavender-ink",
  sand: "bg-sand-ink",
  amber: "bg-amber-ink",
};
