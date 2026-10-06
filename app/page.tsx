import type { Metadata } from "next";
import Link from "next/link";
import {
  IconArrowNarrowRight,
  IconBible,
  IconBook2,
  IconChartDots,
  IconCompass,
  IconMessageCircleQuestion,
  IconPlant,
  IconPlant2,
  IconRoute,
} from "@tabler/icons-react";
import SiteNav from "@/components/SiteNav";
import SiteFooter from "@/components/SiteFooter";
import JsonLd from "@/components/JsonLd";
import { organizationJsonLd, websiteJsonLd } from "@/lib/seo/jsonld";

export const metadata: Metadata = {
  title: "Faith Experience — grow where you're planted",
  description:
    "Tell us where you are. We'll help you figure out where to go next. A free spiritual assessment, prayers grounded in Scripture, and a quiet record of your journey.",
  alternates: { canonical: "/" },
  openGraph: {
    title: "Faith Experience — grow where you're planted",
    description:
      "Tell us where you are. We'll help you figure out where to go next.",
    url: "/",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: "Faith Experience — grow where you're planted",
    description:
      "Tell us where you are. We'll help you figure out where to go next.",
  },
};

const STEPS = [
  {
    icon: IconCompass,
    n: "01",
    title: "Assess",
    body: "Answer a short set of honest questions. No right answers, no scores to pass.",
  },
  {
    icon: IconBook2,
    n: "02",
    title: "Discover",
    body: "Receive scripture, prayers and readings chosen for the season you're actually in.",
  },
  {
    icon: IconPlant,
    n: "03",
    title: "Grow",
    body: "Keep a quiet record of what you're learning, and return whenever you need it.",
  },
];

const FEATURES = [
  {
    icon: IconChartDots,
    bg: "bg-sage",
    ink: "text-sage-ink",
    title: "Spiritual assessment",
    body: "A gentle reflection on where your faith feels alive and where it feels tired.",
    href: "/assessment",
  },
  {
    icon: IconBible,
    bg: "bg-lavender",
    ink: "text-lavender-ink",
    title: "Prayers & scripture",
    body: "Written prayers and passages for morning, evening, grief, gratitude and doubt.",
    href: "/prayers",
  },
  {
    icon: IconMessageCircleQuestion,
    bg: "bg-amber",
    ink: "text-amber-ink",
    title: "Faith Q&A",
    body: "Ask the questions you'd hesitate to raise out loud. Answers grounded in scripture.",
    href: "/ask",
  },
  {
    icon: IconRoute,
    bg: "bg-sand",
    ink: "text-sand-ink",
    title: "My journey",
    body: "A simple dashboard of your reflections, saved readings and where you've been.",
    href: "/journey",
  },
];

export default function HomePage() {
  return (
    <>
      <JsonLd data={[websiteJsonLd(), organizationJsonLd()]} />
      <SiteNav active="/" />

      <section className="mx-auto max-w-[1000px] px-page pt-[clamp(72px,12vw,132px)] pb-[clamp(64px,10vw,116px)] text-center">
        <div className="mb-8 flex items-center justify-center gap-3.5 text-sage-ink">
          <span className="block h-px w-[clamp(40px,12vw,110px)] bg-parchment" />
          <IconPlant2 size={20} aria-hidden />
          <span className="block h-px w-[clamp(40px,12vw,110px)] bg-parchment" />
        </div>
        <h1 className="mx-auto max-w-[15em] font-serif text-[clamp(38px,6.2vw,68px)] leading-[1.12] tracking-[-0.02em] font-normal">
          Tell us where you are. We&rsquo;ll help you figure out where to go
          next.
        </h1>
        <p className="mx-auto mt-6 max-w-[34em] text-[clamp(17px,2vw,20px)] leading-relaxed text-warmgray">
          For Christians with questions and everyone finding their way.
        </p>
        <div className="mt-10 flex flex-wrap justify-center gap-3">
          <Link
            href="/assessment"
            className="rounded-xl bg-primary px-7 py-[15px] font-medium text-white hover:bg-primary-hover"
          >
            Take the free assessment
          </Link>
          <Link
            href="/prayers"
            className="rounded-xl hairline border-parchment bg-white px-7 py-[15px] font-medium text-walnut hover:bg-linen"
          >
            Browse resources
          </Link>
        </div>
      </section>

      <section id="how" className="bg-linen px-page py-[clamp(64px,9vw,104px)]">
        <div className="mx-auto max-w-[1080px]">
          <div className="mx-auto mb-[clamp(40px,6vw,64px)] max-w-[30em] text-center">
            <h2 className="font-serif text-[clamp(28px,3.6vw,40px)] leading-tight font-normal">
              How it works
            </h2>
            <p className="mt-3.5 text-[17px] leading-relaxed text-warmgray">
              Three unhurried steps. Move at whatever pace feels honest.
            </p>
          </div>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] items-stretch gap-6">
            {STEPS.map((s) => (
              <div
                key={s.n}
                className="flex flex-col gap-3.5 rounded-xl hairline border-parchment bg-white px-7 pt-8 pb-[34px]"
              >
                <div className="flex items-center justify-between">
                  <span className="inline-flex h-[46px] w-[46px] items-center justify-center rounded-xl bg-sage text-sage-ink">
                    <s.icon size={22} aria-hidden />
                  </span>
                  <span className="font-serif text-[15px] text-warmgray">
                    {s.n}
                  </span>
                </div>
                <h3 className="font-serif text-2xl font-normal">{s.title}</h3>
                <p className="text-warmgray leading-relaxed">{s.body}</p>
              </div>
            ))}
          </div>
          <div className="mt-8 flex items-center justify-center gap-3 text-sand-ink">
            <span className="block h-px max-w-[180px] flex-1 bg-parchment" />
            <IconArrowNarrowRight size={18} aria-hidden />
            <span className="block h-px max-w-[180px] flex-1 bg-parchment" />
          </div>
        </div>
      </section>

      <section id="features" className="px-page py-[clamp(64px,9vw,112px)]">
        <div className="mx-auto max-w-[1080px]">
          <div className="mb-[clamp(36px,5vw,56px)] max-w-[26em]">
            <h2 className="font-serif text-[clamp(28px,3.6vw,40px)] leading-tight font-normal">
              Everything in one quiet place
            </h2>
            <p className="mt-3.5 text-[17px] leading-relaxed text-warmgray">
              Four ways to tend your faith, built to be picked up and put down.
            </p>
          </div>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(280px,1fr))] gap-6">
            {FEATURES.map((f) => (
              <Link
                key={f.title}
                href={f.href}
                className={`flex flex-col gap-3.5 rounded-xl hairline border-parchment ${f.bg} px-8 pt-9 pb-10`}
              >
                <span
                  className={`inline-flex h-12 w-12 items-center justify-center rounded-xl bg-white ${f.ink}`}
                >
                  <f.icon size={23} aria-hidden />
                </span>
                <h3 className="mt-2 font-serif text-[25px] font-normal text-walnut">
                  {f.title}
                </h3>
                <p className={`leading-relaxed ${f.ink}`}>{f.body}</p>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="bg-sand px-[clamp(24px,6vw,72px)] py-[clamp(72px,10vw,120px)] text-center">
        <blockquote className="mx-auto max-w-[24em] font-serif text-[clamp(26px,4vw,44px)] leading-[1.32] italic text-walnut">
          &ldquo;Come to me, all you who are weary and burdened, and I will
          give you rest.&rdquo;
        </blockquote>
        <p className="mt-7 font-serif text-base text-sand-ink">Matthew 11:28</p>
        <p className="mx-auto mt-5 max-w-[32em] text-[17px] leading-relaxed text-warmgray">
          That verse is the heart of Faith Experience — a place to rest first, and grow
          from there.
        </p>
      </section>

      <section className="bg-sage px-[clamp(24px,6vw,72px)] py-[clamp(72px,10vw,120px)] text-center">
        <h2 className="font-serif text-[clamp(32px,4.6vw,52px)] leading-[1.16] font-normal text-walnut">
          Start your journey today.
        </h2>
        <p className="mt-4 text-lg leading-relaxed text-sage-ink">
          Free to join. No experience required.
        </p>
        <div className="mt-9">
          <Link
            href="/assessment"
            className="inline-block rounded-xl bg-primary px-8 py-4 font-medium text-white hover:bg-primary-hover"
          >
            Discover where you are
          </Link>
        </div>
      </section>

      <SiteFooter />
    </>
  );
}
