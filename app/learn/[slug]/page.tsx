import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { IconArrowNarrowLeft, IconArrowNarrowRight, IconDownload } from "@tabler/icons-react";
import SiteNav from "@/components/SiteNav";
import SiteFooter from "@/components/SiteFooter";
import JsonLd from "@/components/JsonLd";
import { getCollection } from "@/lib/content/collections";
import { getNote, getNotes, noteChapters, noteKindLabel } from "@/lib/content/notes";
import { questionsCitingNote } from "@/lib/content/questions";
import { articleJsonLd, breadcrumbJsonLd } from "@/lib/seo/jsonld";

interface Props {
  params: Promise<{ slug: string }>;
}

export const dynamicParams = false;

export function generateStaticParams() {
  return getNotes()
    .filter((note) => note.kind === "manual")
    .map((note) => ({ slug: note.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const note = getNote(slug);
  if (!note) return {};
  const description = note.summary ?? `${note.title}, chapter by chapter.`;
  return {
    title: note.title,
    description,
    alternates: { canonical: `/learn/${note.slug}` },
    openGraph: { title: note.title, description, url: `/learn/${note.slug}`, type: "article" },
  };
}

export default async function ManualPage({ params }: Props) {
  const { slug } = await params;
  const note = getNote(slug);
  if (!note || note.kind !== "manual") notFound();

  const chapters = noteChapters(note);
  const collection = note.collection ? getCollection(note.collection) : undefined;
  const answers = questionsCitingNote(note.slug);
  const format = note.download.filename.split(".").pop()?.toUpperCase();
  const label = [note.ministry, collection?.title].filter(Boolean).join(" · ") || noteKindLabel(note.kind);

  return (
    <>
      <JsonLd
        data={[
          articleJsonLd({ title: note.title, description: note.summary ?? note.title, path: `/learn/${note.slug}` }),
          breadcrumbJsonLd([
            { name: "Home", path: "/" },
            { name: "Learn", path: "/learn" },
            { name: note.title, path: `/learn/${note.slug}` },
          ]),
        ]}
      />
      <SiteNav active="/learn" />

      <section className="bg-linen px-page py-[clamp(48px,7vw,88px)]">
        <div className="mx-auto max-w-[760px]">
          <Link
            href="/learn"
            className="mb-6 inline-flex items-center gap-2 text-[15px] text-warmgray hover:text-walnut"
          >
            <IconArrowNarrowLeft size={17} aria-hidden />
            All materials
          </Link>

          <header className="rounded-xl hairline border-parchment bg-white p-[clamp(24px,4vw,48px)]">
            <p className="text-[15px] text-sage-ink">{label}</p>
            <h1 className="mt-2 font-serif text-[clamp(28px,4vw,42px)] leading-[1.2] font-normal text-walnut">
              {note.title}
            </h1>
            {note.summary && (
              <p className="mt-5 font-serif text-[clamp(18px,2.2vw,21px)] leading-relaxed text-warmgray">
                {note.summary}
              </p>
            )}
            <div className="mt-7 flex flex-wrap gap-2.5 hairline-t border-parchment pt-6">
              {chapters[0] && (
                <Link
                  href={`/learn/${note.slug}/${chapters[0].slug}`}
                  className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-[11px] text-[15px] font-medium text-white hover:bg-primary-hover"
                >
                  Start reading
                  <IconArrowNarrowRight size={17} aria-hidden />
                </Link>
              )}
              <a
                href={`/notes/${note.slug}/download`}
                download
                className="inline-flex items-center gap-2 rounded-xl hairline border-parchment bg-white px-5 py-[11px] text-[15px] text-warmgray hover:text-walnut"
              >
                <IconDownload size={17} aria-hidden />
                Download{format ? ` (${format})` : ""}
              </a>
            </div>
          </header>

          <section aria-labelledby="inside-heading" className="mt-10">
            <h2 id="inside-heading" className="font-serif text-[clamp(22px,2.8vw,28px)] font-normal text-walnut">
              What&rsquo;s inside
            </h2>
            <ol className="mt-5 flex flex-col gap-3">
              {chapters.map((chapter) => {
                const sections = chapter.sections.filter((s) => s.level <= 3);
                return (
                  <li key={chapter.slug} className="rounded-xl hairline border-parchment bg-white px-5 py-4">
                    <Link
                      href={`/learn/${note.slug}/${chapter.slug}`}
                      className="flex items-baseline justify-between gap-4 hover:underline"
                    >
                      <span className="font-serif text-[19px] text-walnut">{chapter.title}</span>
                      <span className="shrink-0 text-[14px] text-warmgray">{chapter.minutes} min</span>
                    </Link>
                    {sections.length > 0 && (
                      <ul className="mt-2 flex flex-col gap-1">
                        {sections.map((section) => (
                          <li key={section.id}>
                            <Link
                              href={`/learn/${note.slug}/${chapter.slug}#${section.id}`}
                              className="text-[15px] text-warmgray hover:text-walnut"
                            >
                              {section.title}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ol>
          </section>

          {answers.length > 0 && (
            <section aria-labelledby="answers-heading" className="mt-10">
              <h2 id="answers-heading" className="font-serif text-[clamp(22px,2.8vw,28px)] font-normal text-walnut">
                Questions this manual answers
              </h2>
              <ul className="mt-5 flex flex-col gap-3">
                {answers.map((q) => (
                  <li key={q.slug}>
                    <Link
                      href={`/ask/${q.slug}`}
                      className="block rounded-xl hairline border-parchment bg-white px-5 py-4 font-serif text-[19px] text-walnut hover:bg-sage"
                    >
                      {q.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </section>

      <SiteFooter />
    </>
  );
}
