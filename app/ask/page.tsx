import type { Metadata } from "next";
import Link from "next/link";
import { IconArrowNarrowRight, IconMessageCircleQuestion, IconNotes } from "@tabler/icons-react";
import SiteNav from "@/components/SiteNav";
import SiteFooter from "@/components/SiteFooter";
import JsonLd from "@/components/JsonLd";
import AskBox from "@/components/ask/AskBox";
import { getQuestions } from "@/lib/content/questions";
import { getNotes, noteHref, noteKindLabel } from "@/lib/content/notes";
import type { AskIndex } from "@/lib/content/match";
import { breadcrumbJsonLd } from "@/lib/seo/jsonld";
import { ACCENTS, accentAt } from "@/lib/ui/accents";

export const metadata: Metadata = {
  title: "Questions, answered from Scripture",
  description:
    "Honest questions about faith, answered from the Bible and our sermon notes — with every source shown, so you can read it for yourself.",
  alternates: { canonical: "/ask" },
  openGraph: {
    title: "Questions, answered from Scripture",
    description:
      "Honest questions about faith, answered from the Bible and our sermon notes, with every source shown.",
    url: "/ask",
    type: "website",
  },
};

export default function AskPage() {
  const questions = getQuestions();
  const notes = getNotes();
  const hasNotes = notes.length > 0;
  const keywordsOf = new Map(notes.map((n) => [n.slug, n.keywords]));
  // What the ask box matches against, in the browser. An answer inherits the
  // keywords of the notes it cites, so "Mecca" finds answers built on the
  // Finding Salaam manual as well as the manual itself.
  const index: AskIndex = {
    questions: questions.map((q) => ({
      slug: q.slug,
      title: q.title,
      question: q.question,
      excerpt: q.excerpt,
      topics: q.topics,
      keywords: [...new Set(q.citations.flatMap((c) => (c.note ? (keywordsOf.get(c.note.slug) ?? []) : [])))],
    })),
    notes: notes.map((n) => ({
      slug: n.slug,
      title: n.title,
      label: noteKindLabel(n.kind),
      href: noteHref(n),
      summary: n.summary,
      keywords: n.keywords,
    })),
  };

  return (
    <>
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "Home", path: "/" },
          { name: "Ask", path: "/ask" },
        ])}
      />
      <SiteNav active="/ask" />

      <section className="mx-auto max-w-[760px] px-page pt-[clamp(56px,8vw,100px)] pb-[clamp(36px,5vw,52px)] text-center">
        <h1 className="font-serif text-[clamp(34px,5.2vw,56px)] leading-[1.14] tracking-[-0.02em] font-normal">
          The questions you&rsquo;d hesitate to ask out loud.
        </h1>
        <p className="mx-auto mt-[22px] max-w-[32em] text-[clamp(17px,2vw,20px)] leading-relaxed text-warmgray">
          Each answer is drawn from Scripture and our teaching, and shows you
          exactly where every point comes from.
        </p>
      </section>

      <section className="px-page pb-[clamp(40px,6vw,64px)]">
        <div className="mx-auto max-w-[760px]">
          <AskBox index={index} />
        </div>
      </section>

      <section className="px-page pb-[clamp(56px,8vw,96px)]">
        <div className="mx-auto max-w-[1080px]">
          {questions.length ? (
            <div className="grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-6">
              {questions.map((q, i) => {
                const a = ACCENTS[accentAt(i)];
                return (
                  <article
                    key={q.slug}
                    className={`flex flex-col gap-4 rounded-xl hairline border-parchment ${a.bg} px-[30px] pt-[30px] pb-6`}
                  >
                    {!q.reviewed && (
                      <span className="self-start rounded-xl bg-white px-[13px] py-1.5 text-sm text-amber-ink">
                        Unreviewed draft
                      </span>
                    )}
                    <h2 className="font-serif text-[25px] leading-tight font-normal text-walnut">
                      <Link href={`/ask/${q.slug}`} className="text-walnut hover:underline">
                        {q.title}
                      </Link>
                    </h2>
                    <p className="font-serif text-lg leading-relaxed text-warmgray">{q.excerpt}</p>
                    <div className="mt-auto flex items-center justify-between gap-3 hairline-t border-parchment pt-[18px]">
                      <span className={`text-sm ${a.ink}`}>
                        {q.citations.length} {q.citations.length === 1 ? "source" : "sources"}
                      </span>
                      <Link
                        href={`/ask/${q.slug}`}
                        className="flex items-center gap-2 rounded-xl hairline border-parchment bg-white px-3.5 py-2 text-sm text-warmgray hover:text-walnut"
                      >
                        Read the answer
                        <IconArrowNarrowRight size={17} aria-hidden />
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="mx-auto max-w-[640px] rounded-xl hairline border-parchment bg-lavender p-[clamp(28px,4vw,48px)] text-center">
              <IconMessageCircleQuestion size={28} className="mx-auto text-lavender-ink" aria-hidden />
              <p className="mx-auto mt-4 max-w-[30em] text-[17px] leading-relaxed text-lavender-ink">
                The first answers are still being written and checked.
              </p>
            </div>
          )}
        </div>
      </section>

      {hasNotes && (
        <section className="bg-linen px-page py-[clamp(56px,8vw,96px)]">
          <div className="mx-auto max-w-[760px]">
            <div className="rounded-xl hairline border-parchment bg-sage p-[clamp(24px,3vw,36px)]">
              <h2 className="font-serif text-[clamp(22px,2.6vw,26px)] font-normal text-walnut">
                The teaching behind the answers
              </h2>
              <p className="mt-3 text-[16px] leading-relaxed text-sage-ink">
                Read or download the sermon notes and training manuals these
                answers draw on.
              </p>
              <Link
                href="/learn"
                className="mt-5 inline-flex items-center gap-2 rounded-xl hairline border-parchment bg-white px-5 py-[11px] text-[15px] text-sage-ink hover:text-walnut"
              >
                <IconNotes size={17} aria-hidden />
                Learn
              </Link>
            </div>
          </div>
        </section>
      )}

      <SiteFooter />
    </>
  );
}
