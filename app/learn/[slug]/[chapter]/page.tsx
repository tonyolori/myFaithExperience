import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { IconArrowNarrowLeft, IconArrowNarrowRight, IconDownload } from "@tabler/icons-react";
import SiteNav from "@/components/SiteNav";
import SiteFooter from "@/components/SiteFooter";
import JsonLd from "@/components/JsonLd";
import ActivityPing from "@/components/ActivityPing";
import Markdown from "@/components/content/Markdown";
import { getNote, getNotes, noteChapters } from "@/lib/content/notes";
import { questionsCitingChapter } from "@/lib/content/questions";
import { articleJsonLd, breadcrumbJsonLd } from "@/lib/seo/jsonld";

interface Props {
  params: Promise<{ slug: string; chapter: string }>;
}

export const dynamicParams = false;

export function generateStaticParams() {
  return getNotes()
    .filter((note) => note.kind === "manual")
    .flatMap((note) => noteChapters(note).map((chapter) => ({ slug: note.slug, chapter: chapter.slug })));
}

function find(slug: string, chapterSlug: string) {
  const note = getNote(slug);
  if (!note || note.kind !== "manual") return null;
  const chapters = noteChapters(note);
  const index = chapters.findIndex((c) => c.slug === chapterSlug);
  if (index < 0) return null;
  return { note, chapters, chapter: chapters[index], index };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, chapter } = await params;
  const found = find(slug, chapter);
  if (!found) return {};
  const title = `${found.chapter.title} — ${found.note.title}`;
  const description = `${found.chapter.title}, from ${found.note.title}.`;
  return {
    title,
    description,
    alternates: { canonical: `/learn/${slug}/${chapter}` },
    openGraph: { title, description, url: `/learn/${slug}/${chapter}`, type: "article" },
  };
}

export default async function ChapterPage({ params }: Props) {
  const { slug, chapter: chapterSlug } = await params;
  const found = find(slug, chapterSlug);
  if (!found) notFound();
  const { note, chapters, chapter, index } = found;
  const previous = chapters[index - 1];
  const next = chapters[index + 1];
  const contents = chapter.sections.filter((s) => s.level <= 3);
  const nested = contents.some((s) => s.level === 2);
  const answers = questionsCitingChapter(note.slug, chapter.slug);
  const path = `/learn/${note.slug}/${chapter.slug}`;

  return (
    <>
      <JsonLd
        data={[
          articleJsonLd({ title: chapter.title, description: `${chapter.title}, from ${note.title}.`, path }),
          breadcrumbJsonLd([
            { name: "Home", path: "/" },
            { name: "Learn", path: "/learn" },
            { name: note.title, path: `/learn/${note.slug}` },
            { name: chapter.title, path },
          ]),
        ]}
      />
      <ActivityPing />
      <SiteNav active="/learn" />

      <section className="bg-linen px-page py-[clamp(48px,7vw,88px)]">
        <div className="mx-auto max-w-[760px]">
          <Link
            href={`/learn/${note.slug}`}
            className="mb-6 inline-flex items-center gap-2 text-[15px] text-warmgray hover:text-walnut"
          >
            <IconArrowNarrowLeft size={17} aria-hidden />
            {note.title}
          </Link>

          <article className="rounded-xl hairline border-parchment bg-white p-[clamp(24px,4vw,48px)]">
            <p className="text-[15px] text-sage-ink">
              Part {chapter.number} of {chapters.length} · {chapter.minutes} min read
            </p>
            <h1 className="mt-2 font-serif text-[clamp(28px,4vw,42px)] leading-[1.2] font-normal text-walnut">
              {chapter.title}
            </h1>

            {contents.length > 1 && (
              <nav aria-label="In this chapter" className="mt-6 rounded-xl bg-linen px-5 py-4">
                <p className="text-[14px] text-warmgray">In this chapter</p>
                <ul className="mt-2 flex flex-col gap-1">
                  {contents.map((section) => (
                    <li key={section.id} className={section.level === 3 && nested ? "pl-4" : undefined}>
                      <a href={`#${section.id}`} className="text-[15px] text-walnut hover:text-amber-ink">
                        {section.title}
                      </a>
                    </li>
                  ))}
                </ul>
              </nav>
            )}

            <div className="mt-8">
              <Markdown source={chapter.body} />
            </div>
          </article>

          <nav aria-label="Chapters" className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {previous ? (
              <Link
                href={`/learn/${note.slug}/${previous.slug}`}
                className="flex flex-col rounded-xl hairline border-parchment bg-white px-5 py-4 hover:bg-sand"
              >
                <span className="flex items-center gap-1.5 text-[14px] text-warmgray">
                  <IconArrowNarrowLeft size={16} aria-hidden />
                  Previous
                </span>
                <span className="mt-1 font-serif text-[18px] text-walnut">{previous.title}</span>
              </Link>
            ) : (
              <span />
            )}
            {next ? (
              <Link
                href={`/learn/${note.slug}/${next.slug}`}
                className="flex flex-col rounded-xl hairline border-parchment bg-white px-5 py-4 text-right hover:bg-sand"
              >
                <span className="flex items-center justify-end gap-1.5 text-[14px] text-warmgray">
                  Next
                  <IconArrowNarrowRight size={16} aria-hidden />
                </span>
                <span className="mt-1 font-serif text-[18px] text-walnut">{next.title}</span>
              </Link>
            ) : (
              <Link
                href={`/learn/${note.slug}`}
                className="flex flex-col rounded-xl hairline border-parchment bg-sage px-5 py-4 text-right"
              >
                <span className="text-[14px] text-sage-ink">You&rsquo;ve reached the end</span>
                <span className="mt-1 font-serif text-[18px] text-walnut">Back to the contents</span>
              </Link>
            )}
          </nav>

          {answers.length > 0 && (
            <section aria-labelledby="answers-heading" className="mt-10">
              <h2 id="answers-heading" className="font-serif text-[clamp(22px,2.8vw,28px)] font-normal text-walnut">
                Questions this chapter helps answer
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

          <div className="mt-10 flex flex-wrap items-center justify-between gap-4 rounded-xl hairline border-parchment bg-white px-5 py-4">
            <p className="text-[15px] text-warmgray">Want the whole manual to keep?</p>
            <a
              href={`/notes/${note.slug}/download`}
              download
              className="inline-flex items-center gap-2 rounded-xl hairline border-parchment bg-white px-4 py-2 text-[15px] text-warmgray hover:text-walnut"
            >
              <IconDownload size={17} aria-hidden />
              Download
            </a>
          </div>
        </div>
      </section>

      <SiteFooter />
    </>
  );
}
