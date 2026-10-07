import type { Metadata } from "next";
import Link from "next/link";
import { IconArrowNarrowRight, IconBook2, IconDownload, IconExternalLink, IconNotes } from "@tabler/icons-react";
import SiteNav from "@/components/SiteNav";
import SiteFooter from "@/components/SiteFooter";
import JsonLd from "@/components/JsonLd";
import Markdown from "@/components/content/Markdown";
import { getCollections } from "@/lib/content/collections";
import { type Note, getNotes, noteByline, noteChapters, noteKindLabel } from "@/lib/content/notes";
import { breadcrumbJsonLd } from "@/lib/seo/jsonld";
import { ACCENTS, accentAt } from "@/lib/ui/accents";

export const metadata: Metadata = {
  title: "Learn",
  description:
    "Training manuals and teaching from Celebration Church International, to read chapter by chapter, download and ask about.",
  alternates: { canonical: "/learn" },
};

function readingTime(minutes: number): string {
  if (minutes < 60) return `${minutes} min read`;
  const hours = Math.round(minutes / 30) / 2;
  return `About ${hours} ${hours === 1 ? "hour" : "hours"} to read`;
}

function ManualCard({ note, index }: { note: Note; index: number }) {
  const a = ACCENTS[accentAt(index)];
  const chapters = noteChapters(note);
  const minutes = chapters.reduce((sum, c) => sum + c.minutes, 0);
  return (
    <article className={`flex flex-col gap-3 rounded-xl hairline border-parchment ${a.bg} px-[30px] pt-[30px] pb-6`}>
      <p className={`text-sm ${a.ink}`}>{[note.ministry, noteKindLabel(note.kind)].filter(Boolean).join(" · ")}</p>
      <h3 className="font-serif text-[25px] leading-tight font-normal text-walnut">
        <Link href={`/learn/${note.slug}`} className="text-walnut hover:underline">
          {note.title}
        </Link>
      </h3>
      {note.summary && <p className="font-serif text-lg leading-relaxed text-warmgray">{note.summary}</p>}
      <p className="text-sm text-warmgray">
        {chapters.length} {chapters.length === 1 ? "part" : "parts"} · {readingTime(minutes)}
      </p>
      <div className="mt-auto flex flex-wrap items-center gap-2 hairline-t border-parchment pt-[18px]">
        <Link
          href={`/learn/${note.slug}`}
          className="flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-hover"
        >
          Start learning
          <IconArrowNarrowRight size={17} aria-hidden />
        </Link>
        <a
          href={`/notes/${note.slug}/download`}
          download
          className="flex items-center gap-2 rounded-xl hairline border-parchment bg-white px-3.5 py-2 text-sm text-warmgray hover:text-walnut"
        >
          <IconDownload size={17} aria-hidden />
          Download
        </a>
      </div>
    </article>
  );
}

function SermonList({ notes }: { notes: Note[] }) {
  return (
    <ul className="flex flex-col gap-3">
      {notes.map((note) => (
        <li key={note.slug}>
          <Link
            href={`/notes/${note.slug}`}
            className="flex items-center justify-between gap-4 rounded-xl hairline border-parchment bg-white px-5 py-4 hover:bg-linen"
          >
            <span>
              <span className="block font-serif text-[19px] text-walnut">{note.title}</span>
              {noteByline(note) && <span className="mt-0.5 block text-[14px] text-warmgray">{noteByline(note)}</span>}
            </span>
            <IconNotes size={18} className="shrink-0 text-sage-ink" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function LearnPage() {
  const notes = getNotes();
  const collections = getCollections()
    .map((collection) => {
      const own = notes.filter((n) => n.collection === collection.slug);
      return {
        collection,
        manuals: own.filter((n) => n.kind === "manual"),
        sermons: own.filter((n) => n.kind === "sermon"),
      };
    })
    .filter((group) => group.manuals.length || group.sermons.length);
  const otherManuals = notes.filter((n) => n.kind === "manual" && !n.collection);

  return (
    <>
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "Home", path: "/" },
          { name: "Learn", path: "/learn" },
        ])}
      />
      <SiteNav active="/learn" />

      <section className="mx-auto max-w-[760px] px-page pt-[clamp(56px,8vw,100px)] pb-[clamp(36px,5vw,52px)] text-center">
        <h1 className="font-serif text-[clamp(34px,5.2vw,56px)] leading-[1.14] tracking-[-0.02em] font-normal">
          Learn.
        </h1>
        <p className="mx-auto mt-[22px] max-w-[32em] text-[clamp(17px,2vw,20px)] leading-relaxed text-warmgray">
          Training manuals and teaching from our church. Read them chapter by
          chapter, download them to keep, and ask about anything they cover.
        </p>
      </section>

      {collections.map(({ collection, manuals, sermons }) => (
        <section
          key={collection.slug}
          aria-labelledby={`collection-${collection.slug}`}
          className="px-page pb-[clamp(56px,8vw,96px)]"
        >
          <div className="mx-auto max-w-[1080px]">
            <div className="mb-8 max-w-[760px]">
              <h2
                id={`collection-${collection.slug}`}
                className="font-serif text-[clamp(26px,3.4vw,34px)] font-normal text-walnut"
              >
                {collection.title}
              </h2>
              {collection.summary && (
                <p className="mt-3 text-[17px] leading-relaxed text-warmgray">{collection.summary}</p>
              )}
              {collection.body && (
                <div className="mt-4">
                  <Markdown source={collection.body} />
                </div>
              )}
              {collection.website && (
                <a
                  href={collection.website}
                  rel="noopener noreferrer"
                  className="mt-3 inline-flex items-center gap-1.5 text-[15px] text-amber-ink"
                >
                  <IconExternalLink size={16} aria-hidden />
                  Visit {collection.title}
                </a>
              )}
            </div>

            {manuals.length > 0 && (
              <div className="grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-6">
                {manuals.map((note, i) => (
                  <ManualCard key={note.slug} note={note} index={i} />
                ))}
              </div>
            )}

            {sermons.length > 0 && (
              <div className="mt-10 max-w-[760px]">
                <h3 className="mb-4 font-serif text-[clamp(21px,2.6vw,25px)] font-normal text-walnut">Sermon notes</h3>
                <SermonList notes={sermons} />
              </div>
            )}
          </div>
        </section>
      ))}

      {otherManuals.length > 0 && (
        <section className="px-page pb-[clamp(56px,8vw,96px)]">
          <div className="mx-auto max-w-[1080px]">
            <h2 className="mb-8 font-serif text-[clamp(26px,3.4vw,34px)] font-normal text-walnut">More to learn</h2>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-6">
              {otherManuals.map((note, i) => (
                <ManualCard key={note.slug} note={note} index={i} />
              ))}
            </div>
          </div>
        </section>
      )}

      {!collections.length && !otherManuals.length && (
        <section className="px-page pb-[clamp(56px,8vw,96px)]">
          <div className="mx-auto max-w-[640px] rounded-xl hairline border-parchment bg-sand p-[clamp(28px,4vw,48px)] text-center">
            <IconBook2 size={28} className="mx-auto text-sand-ink" aria-hidden />
            <p className="mx-auto mt-4 max-w-[30em] text-[17px] leading-relaxed text-sand-ink">
              Materials are on their way.
            </p>
          </div>
        </section>
      )}

      <section className="bg-linen px-page py-[clamp(56px,8vw,96px)]">
        <div className="mx-auto max-w-[760px] text-center">
          <h2 className="font-serif text-[clamp(24px,3vw,30px)] font-normal text-walnut">Have a question as you read?</h2>
          <p className="mx-auto mt-3 max-w-[32em] text-[17px] leading-relaxed text-warmgray">
            Ask it. Answers are drawn from Scripture and from these materials, and
            show you exactly where each point comes from.
          </p>
          <Link
            href="/ask"
            className="mt-6 inline-flex rounded-xl bg-primary px-5 py-[11px] text-[15px] font-medium text-white hover:bg-primary-hover"
          >
            Ask a question
          </Link>
        </div>
      </section>

      <SiteFooter />
    </>
  );
}
