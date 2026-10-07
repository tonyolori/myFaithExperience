import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { IconArrowNarrowLeft, IconDownload } from "@tabler/icons-react";
import SiteNav from "@/components/SiteNav";
import SiteFooter from "@/components/SiteFooter";
import JsonLd from "@/components/JsonLd";
import ActivityPing from "@/components/ActivityPing";
import Markdown from "@/components/content/Markdown";
import { getCollection } from "@/lib/content/collections";
import { getNote, getNotes, noteByline, noteKindLabel } from "@/lib/content/notes";
import { questionsCitingNote } from "@/lib/content/questions";
import { articleJsonLd, breadcrumbJsonLd } from "@/lib/seo/jsonld";

interface Props {
  params: Promise<{ slug: string }>;
}

export const dynamicParams = false;

export function generateStaticParams() {
  // Manuals are read a chapter at a time on /learn.
  return getNotes()
    .filter((note) => note.kind === "sermon")
    .map((note) => ({ slug: note.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const note = getNote(slug);
  if (!note) return {};
  const description = note.summary ?? `Sermon notes: ${note.title}.`;
  return {
    title: note.title,
    description,
    alternates: { canonical: `/notes/${note.slug}` },
    openGraph: { title: note.title, description, url: `/notes/${note.slug}`, type: "article" },
  };
}

export default async function NotePage({ params }: Props) {
  const { slug } = await params;
  const note = getNote(slug);
  if (!note || note.kind !== "sermon") notFound();
  const collection = note.collection ? getCollection(note.collection) : undefined;

  const byline = noteByline(note);
  const citedBy = questionsCitingNote(note.slug);
  const isOriginal = note.download.path !== null;
  const format = note.download.filename.split(".").pop()?.toUpperCase();

  return (
    <>
      <JsonLd
        data={[
          articleJsonLd({
            title: note.title,
            description: note.summary ?? note.title,
            path: `/notes/${note.slug}`,
          }),
          breadcrumbJsonLd([
            { name: "Home", path: "/" },
            { name: "Sermon notes", path: "/notes" },
            { name: note.title, path: `/notes/${note.slug}` },
          ]),
        ]}
      />
      <ActivityPing />
      <SiteNav />

      <section className="bg-linen px-page py-[clamp(48px,7vw,88px)]">
        <div className="mx-auto max-w-[760px]">
          <Link
            href="/notes"
            className="mb-6 inline-flex items-center gap-2 text-[15px] text-warmgray hover:text-walnut"
          >
            <IconArrowNarrowLeft size={17} aria-hidden />
            All sermon notes
          </Link>

          <article className="rounded-xl hairline border-parchment bg-white p-[clamp(24px,4vw,48px)]">
            <p className="text-[15px] text-sage-ink">
              {[noteKindLabel(note.kind), byline].filter(Boolean).join(" · ")}
            </p>
            {collection && (
              <Link href="/learn" className="mt-1 inline-block text-[14px] text-warmgray hover:text-walnut">
                From {collection.title}
              </Link>
            )}
            <h1 className="mt-2 font-serif text-[clamp(28px,4vw,42px)] leading-[1.2] font-normal text-walnut">
              {note.title}
            </h1>
            {note.scripture.length > 0 && (
              <p className="mt-3 text-[15px] text-amber-ink">{note.scripture.join(" · ")}</p>
            )}
            {note.summary && (
              <p className="mt-5 font-serif text-[clamp(18px,2.2vw,21px)] italic leading-relaxed text-warmgray">
                {note.summary}
              </p>
            )}
            <div className="mt-6 hairline-t border-parchment pt-6">
              <a
                href={`/notes/${note.slug}/download`}
                download
                className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-[11px] text-[15px] font-medium text-white hover:bg-primary-hover"
              >
                <IconDownload size={17} aria-hidden />
                Download {isOriginal ? `the notes (${format})` : "as text"}
              </a>
            </div>
            <div className="mt-8">
              <Markdown source={note.body} />
            </div>
          </article>

          {citedBy.length > 0 && (
            <section aria-labelledby="cited-heading" className="mt-10">
              <h2 id="cited-heading" className="font-serif text-[clamp(22px,2.8vw,28px)] font-normal text-walnut">
                Questions these notes answer
              </h2>
              <ul className="mt-5 flex flex-col gap-3">
                {citedBy.map((q) => (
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
