import type { Metadata } from "next";
import Link from "next/link";
import { IconHeart, IconMoodSmile, IconUser } from "@tabler/icons-react";
import SiteNav from "@/components/SiteNav";
import SiteFooter from "@/components/SiteFooter";
import JsonLd from "@/components/JsonLd";
import ProfileBars from "@/components/results/ProfileBars";
import { breadcrumbJsonLd } from "@/lib/seo/jsonld";
import { QUESTION_COUNT } from "@/lib/assessment/questions";
import type { Level } from "@/lib/assessment/types";

export const metadata: Metadata = {
  title: "The spiritual assessment",
  description:
    "A gentle, free reflection across five areas of your faith — Bible, prayer, salvation, discipline, and doubt. Nothing is timed and nothing is shared.",
  alternates: { canonical: "/assessment" },
  openGraph: {
    title: "The Faith Experience spiritual assessment",
    description:
      "A gentle, free reflection across five areas of your faith. Nothing is timed and nothing is shared.",
    url: "/assessment",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: "The Faith Experience spiritual assessment",
    description:
      "A gentle, free reflection across five areas of your faith.",
  },
};

/** The sample reflection from the design — illustrative only. */
const SAMPLE: { label: string; score: number; level: Level }[] = [
  { label: "Bible understanding", score: 26, level: "Beginner" },
  { label: "Prayer life", score: 52, level: "Developing" },
  { label: "Salvation clarity", score: 88, level: "Strong" },
  { label: "Spiritual discipline", score: 30, level: "Beginner" },
  { label: "Faith & doubt", score: 68, level: "Growing" },
];

export default function AssessmentIntroPage() {
  return (
    <>
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "Home", path: "/" },
          { name: "Assessment", path: "/assessment" },
        ])}
      />
      <SiteNav active="/assessment" />

      <section className="mx-auto max-w-[860px] px-page pt-[clamp(56px,8vw,100px)] pb-[clamp(36px,5vw,52px)] text-center">
        <h1 className="mx-auto font-serif text-[clamp(34px,5.2vw,56px)] leading-[1.14] tracking-[-0.02em] font-normal">
          Where are you, honestly?
        </h1>
        <p className="mx-auto mt-[22px] max-w-[32em] text-[clamp(17px,2vw,20px)] leading-relaxed text-warmgray">
          {QUESTION_COUNT} unhurried questions across five areas of your
          faith. Nothing is timed and nothing is shared — you can go back and
          change any answer.
        </p>
        <div className="mt-10">
          <Link
            href="/assessment/start"
            className="inline-block rounded-xl bg-primary px-8 py-4 font-medium text-white hover:bg-primary-hover"
          >
            Begin the assessment
          </Link>
        </div>
        <p className="mt-4 text-[15px] text-warmgray">
          Free, private, and saved on this device as you go.
        </p>
      </section>

      <section className="px-page py-[clamp(64px,9vw,108px)]">
        <div className="mx-auto max-w-[860px]">
          <div className="mx-auto mb-10 max-w-[32em] text-center">
            <h2 className="font-serif text-[clamp(27px,3.6vw,40px)] leading-tight font-normal">
              Here&rsquo;s what you&rsquo;ll see at the end
            </h2>
            <p className="mt-3.5 text-[17px] leading-relaxed text-warmgray">
              A picture of your season in words — not a grade. This is a
              sample.
            </p>
          </div>
          <div className="rounded-xl hairline border-parchment bg-white p-[clamp(24px,3.5vw,40px)]">
            <div className="flex flex-wrap items-center justify-between gap-4 hairline-b border-parchment pb-6">
              <div>
                <p className="text-sm text-warmgray">Sample reflection</p>
                <h3 className="mt-1.5 font-serif text-[26px] font-normal">
                  Where you are right now
                </h3>
              </div>
              <span className="rounded-xl bg-sage px-[18px] py-[9px] text-[15px] font-medium text-sage-ink">
                Growing
              </span>
            </div>
            <div className="mt-2">
              <ProfileBars rows={SAMPLE} />
            </div>
            <p className="mt-[22px] text-[15px] leading-relaxed text-warmgray">
              Your results are private and help us recommend the right
              resources for you.
            </p>
          </div>
        </div>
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
    </>
  );
}
