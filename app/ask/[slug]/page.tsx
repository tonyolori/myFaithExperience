import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { IconArrowNarrowLeft } from "@tabler/icons-react";
import SiteNav from "@/components/SiteNav";
import SiteFooter from "@/components/SiteFooter";
import JsonLd from "@/components/JsonLd";
import ActivityPing from "@/components/ActivityPing";
import AiFeedback from "@/components/feedback/AiFeedback";
import AnswerProse from "@/components/ask/AnswerProse";
import SourceList from "@/components/ask/SourceList";
import { getQuestion, getQuestions } from "@/lib/content/questions";
import { articleJsonLd, breadcrumbJsonLd } from "@/lib/seo/jsonld";

interface Props {
  params: Promise<{ slug: string }>;
}

export const dynamicParams = false;

export function generateStaticParams() {
  return getQuestions().map((q) => ({ slug: q.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const q = getQuestion(slug);
  if (!q) return {};
  return {
    title: q.title,
    description: q.excerpt,
    alternates: { canonical: `/ask/${q.slug}` },
    openGraph: { title: q.title, description: q.excerpt, url: `/ask/${q.slug}`, type: "article" },
    twitter: { card: "summary", title: q.title, description: q.excerpt },
    ...(q.reviewed ? {} : { robots: { index: false } }),
  };
}

export default async function QuestionPage({ params }: Props) {
  const { slug } = await params;
  const q = getQuestion(slug);
  if (!q) notFound();

  const more = getQuestions()
    .filter((other) => other.slug !== q.slug)
    .slice(0, 4);

  return (
    <>
      <JsonLd
        data={[
          articleJsonLd({ title: q.title, description: q.excerpt, path: `/ask/${q.slug}` }),
          breadcrumbJsonLd([
            { name: "Home", path: "/" },
            { name: "Ask", path: "/ask" },
            { name: q.title, path: `/ask/${q.slug}` },
          ]),
        ]}
      />
      <ActivityPing />
      <SiteNav active="/ask" />

      <section className="bg-linen px-page py-[clamp(48px,7vw,88px)]">
        <div className="mx-auto max-w-[760px]">
          <Link
            href="/ask"
            className="mb-6 inline-flex items-center gap-2 text-[15px] text-warmgray hover:text-walnut"
          >
            <IconArrowNarrowLeft size={17} aria-hidden />
            All questions
          </Link>

          <article className="rounded-xl hairline border-parchment bg-white p-[clamp(24px,4vw,48px)]">
            {!q.reviewed && (
              <p className="mb-6 rounded-xl bg-amber px-4 py-3 text-[15px] text-amber-ink">
                Unreviewed draft — visible in development only. Check each
                source below, edit the prose, then set{" "}
                <code>reviewed: true</code>.
              </p>
            )}
            {q.topics.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {q.topics.map((topic) => (
                  <span key={topic} className="rounded-xl bg-lavender px-[13px] py-1.5 text-sm text-lavender-ink">
                    {topic}
                  </span>
                ))}
              </div>
            )}
            <h1 className="mt-4 font-serif text-[clamp(28px,4vw,42px)] leading-[1.2] font-normal text-walnut">
              {q.title}
            </h1>
            {q.question !== q.title && (
              <p className="mt-3 text-[16px] italic text-warmgray">&ldquo;{q.question}&rdquo;</p>
            )}
            <div className="mt-8">
              <AnswerProse paragraphs={q.answer} citations={q.citations} />
            </div>
          </article>

          {q.citations.length > 0 && (
            <section aria-labelledby="sources-heading" className="mt-10">
              <h2 id="sources-heading" className="font-serif text-[clamp(22px,2.8vw,28px)] font-normal text-walnut">
                Where this comes from
              </h2>
              <p className="mt-2 mb-5 text-[15px] text-warmgray">
                Every numbered point in the answer rests on one of these. Read
                them for yourself.
              </p>
              <SourceList citations={q.citations} />
            </section>
          )}

          {q.furtherReading.length > 0 && (
            <section aria-labelledby="further-heading" className="mt-10">
              <h2 id="further-heading" className="font-serif text-[clamp(20px,2.4vw,24px)] font-normal text-walnut">
                Further reading
              </h2>
              <ul className="mt-4 flex flex-col gap-2 text-[16px] leading-relaxed text-warmgray">
                {q.furtherReading.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </section>
          )}

          <div className="mt-10">
            <AiFeedback
              kind="answer"
              response={q.answer.join("\n\n")}
              references={q.citations.map((c) => c.label)}
              contentRef={q.slug}
              page={`/ask/${q.slug}`}
            />
          </div>
        </div>
      </section>

      {more.length > 0 && (
        <section className="px-page py-[clamp(56px,8vw,96px)]">
          <div className="mx-auto max-w-[760px]">
            <h2 className="mb-6 font-serif text-[clamp(24px,3.2vw,32px)] font-normal">More questions.</h2>
            <ul className="flex flex-col gap-3">
              {more.map((other) => (
                <li key={other.slug}>
                  <Link
                    href={`/ask/${other.slug}`}
                    className="block rounded-xl hairline border-parchment px-5 py-4 font-serif text-[19px] text-walnut hover:bg-linen"
                  >
                    {other.title}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <SiteFooter />
    </>
  );
}
