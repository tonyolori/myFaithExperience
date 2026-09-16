import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { IconCheck } from "@tabler/icons-react";
import SiteNav from "@/components/SiteNav";
import SiteFooter from "@/components/SiteFooter";
import OptionButton from "@/components/assessment/OptionButton";
import ProfileBars from "@/components/results/ProfileBars";
import FocusCard from "@/components/results/FocusCard";
import PrayerCard from "@/components/prayers/PrayerCard";
import AskForPrayerBox from "@/components/prayers/AskForPrayerBox";
import { getPrayers } from "@/lib/content/prayers";
import { TOPICS } from "@/lib/content/topics";
import type { Level } from "@/lib/assessment/types";
import { ACCENTS, ACCENT_CYCLE, accentAt } from "@/lib/ui/accents";

export const metadata: Metadata = {
  title: "Design system",
  robots: { index: false, follow: false },
};

const LEVELS: { level: Level; score: number }[] = [
  { level: "Needs attention", score: 18 },
  { level: "Beginner", score: 30 },
  { level: "Developing", score: 52 },
  { level: "Growing", score: 68 },
  { level: "Strong", score: 88 },
];

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="hairline-t border-parchment py-10">
      <h2 className="mb-6 font-serif text-[26px] font-normal">{title}</h2>
      {children}
    </section>
  );
}

export default function DesignPage() {
  // Dev-only route; robots also disallow it.
  if (process.env.NODE_ENV === "production" && !process.env.SHOW_DESIGN_PAGE) {
    notFound();
  }
  const prayer = getPrayers()[0];
  const prayerLite = {
    slug: prayer.slug,
    title: prayer.title,
    topics: prayer.topics,
    reference: prayer.reference,
    excerpt: prayer.excerpt,
  };

  return (
    <>
      <SiteNav />
      <div className="mx-auto max-w-[1080px] px-page pb-24">
        <section className="py-12">
          <h1 className="font-serif text-[clamp(32px,4.6vw,44px)] font-normal">
            Design system
          </h1>
          <p className="mt-3 max-w-[40em] text-[17px] text-warmgray">
            Every component in every state. 12px radius on everything, 0.5px
            parchment borders, no shadows, no gradients, sentence case
            everywhere.
          </p>
        </section>

        <Section title="Palette">
          <div className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-4">
            {ACCENT_CYCLE.map((name) => {
              const a = ACCENTS[name];
              return (
                <div
                  key={name}
                  className={`rounded-xl hairline border-parchment ${a.bg} p-5`}
                >
                  <p className={`text-[15px] ${a.ink}`}>{name}</p>
                  <div className={`mt-3 h-8 rounded-xl ${a.sel}`} />
                  <p className="mt-2 text-[13px] text-warmgray">
                    fill / ink / selected
                  </p>
                </div>
              );
            })}
            <div className="rounded-xl hairline border-parchment bg-linen p-5">
              <p className="text-[15px] text-walnut">linen / walnut</p>
              <p className="mt-3 text-[15px] text-warmgray">warmgray</p>
              <div className="mt-3 h-8 rounded-xl hairline border-parchment bg-white" />
              <p className="mt-2 text-[13px] text-warmgray">parchment border</p>
            </div>
          </div>
        </Section>

        <Section title="Buttons">
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              className="cursor-pointer rounded-xl border-none bg-primary px-7 py-[15px] text-base font-medium text-white hover:bg-primary-hover"
            >
              Primary
            </button>
            <button
              type="button"
              disabled
              className="cursor-not-allowed rounded-xl hairline border-parchment bg-linen px-7 py-[15px] text-base font-medium text-warmgray"
            >
              Continue
            </button>
            <button
              type="button"
              className="cursor-pointer rounded-xl hairline border-parchment bg-white px-7 py-[15px] text-base font-medium text-walnut hover:bg-linen"
            >
              Secondary
            </button>
            <button
              type="button"
              className="cursor-pointer border-none bg-transparent text-[15px] text-warmgray"
            >
              Back
            </button>
            <button
              type="button"
              disabled
              className="cursor-default border-none bg-transparent text-[15px] text-parchment"
            >
              Back (disabled)
            </button>
          </div>
        </Section>

        <Section title="Topic pills">
          <div className="flex flex-wrap gap-2.5">
            {TOPICS.slice(0, 4).map((t, i) => {
              const a = ACCENTS[accentAt(i)];
              return (
                <span
                  key={t.slug}
                  className={`flex items-center gap-2 rounded-xl hairline border-parchment px-[18px] py-[11px] text-[15px] ${a.bg} ${a.ink}`}
                >
                  {t.name}
                </span>
              );
            })}
            {TOPICS.slice(0, 4).map((t, i) => {
              const a = ACCENTS[accentAt(i)];
              return (
                <span
                  key={`${t.slug}-sel`}
                  className={`flex items-center gap-2 rounded-xl hairline px-[18px] py-[11px] text-[15px] ${a.sel} ${a.ink} ${a.border}`}
                >
                  <IconCheck size={16} aria-hidden />
                  {t.name}
                </span>
              );
            })}
          </div>
        </Section>

        <Section title="Assessment options">
          <div className="grid max-w-[560px] gap-2.5">
            <OptionButton type="scale" label="Scale option — unselected" index={0} selected={false} />
            <OptionButton type="scale" label="Scale option — selected" index={1} selected />
            <OptionButton type="statement" label="Statement option — unselected" index={0} selected={false} />
            <OptionButton type="statement" label="Statement option — selected" index={1} selected />
            <OptionButton type="multi" label="Multi option — unselected" index={0} selected={false} />
            <OptionButton type="multi" label="Multi option — selected" index={1} selected />
          </div>
        </Section>

        <Section title="Category ribbon states">
          <div className="flex flex-wrap gap-8 text-[15px]">
            <span className="border-b-2 border-amber-ink pb-3 text-amber-ink">
              Active
            </span>
            <span className="flex items-center gap-[7px] border-b-2 border-transparent pb-3 text-sage-ink">
              <IconCheck size={15} aria-hidden />
              Complete
            </span>
            <span className="border-b-2 border-transparent pb-3 text-warmgray">
              Upcoming
            </span>
          </div>
          <div className="mt-6 h-1 max-w-[560px] bg-sand">
            <div className="h-full w-2/5 bg-primary" />
          </div>
          <p className="mt-2 text-sm text-warmgray">Question 10 of 25</p>
        </Section>

        <Section title="Level pills">
          <div className="flex flex-wrap gap-3">
            {LEVELS.map(({ level, score }) => {
              const a =
                score < 45
                  ? ACCENTS.sand
                  : score < 65
                    ? ACCENTS.amber
                    : ACCENTS.sage;
              return (
                <span
                  key={level}
                  className={`rounded-xl px-3.5 py-1.5 text-[15px] ${a.bg} ${a.ink}`}
                >
                  {level}
                </span>
              );
            })}
          </div>
        </Section>

        <Section title="Profile bars">
          <div className="max-w-[720px] rounded-xl hairline border-parchment bg-white p-8">
            <ProfileBars
              rows={LEVELS.map(({ level, score }, i) => ({
                label: `Area ${i + 1} — ${level}`,
                score,
                level,
              }))}
            />
          </div>
        </Section>

        <Section title="Focus cards">
          <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-5">
            <FocusCard
              area="bible"
              accent="sand"
              icon="book-2"
              body="Try starting with a daily reading plan. We have resources to help."
              cta="See reading plans"
              href="/resources"
            />
            <FocusCard
              area="discipline"
              accent="amber"
              icon="clock"
              body="Small consistent habits matter more than intensity. See our suggestions."
              cta="See suggestions"
              href="/resources"
            />
          </div>
        </Section>

        <Section title="Prayer card (save toggles live)">
          <div className="grid max-w-[420px]">
            <PrayerCard prayer={prayerLite} accent="sage" />
          </div>
        </Section>

        <Section title="Week dots">
          <div className="flex gap-[9px]">
            {[true, true, false, true, false, false, false].map((on, i) => (
              <span
                key={i}
                className={`block h-7 w-7 rounded-xl hairline ${
                  on
                    ? "border-amber-ink bg-primary"
                    : "border-parchment bg-white"
                }`}
              />
            ))}
          </div>
          <p className="mt-4 text-[15px] text-warmgray">
            Three quiet days so far. There&rsquo;s no streak to lose.
          </p>
        </Section>

        <Section title="Empty states">
          <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-5">
            <div className="rounded-xl hairline border-parchment p-7">
              <p className="text-[15px] text-warmgray">
                Prayers you save will appear here.
              </p>
            </div>
            <div className="rounded-xl hairline border-parchment p-7">
              <p className="text-[15px] text-warmgray">
                Books you save will appear here.
              </p>
            </div>
          </div>
        </Section>

        <Section title="Toast">
          <div className="inline-flex items-center gap-4 rounded-xl hairline border-parchment bg-white px-5 py-3.5 text-[15px] text-walnut">
            <span>Saved on this device — come back any time</span>
            <span className="font-medium text-amber-ink">Go to My journey</span>
            <span className="text-warmgray">✕</span>
          </div>
        </Section>
      </div>

      <AskForPrayerBox />
      <SiteFooter />
    </>
  );
}
