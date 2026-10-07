import type { Metadata } from "next";
import Link from "next/link";
import { IconDownload, IconNotes } from "@tabler/icons-react";
import SiteNav from "@/components/SiteNav";
import SiteFooter from "@/components/SiteFooter";
import JsonLd from "@/components/JsonLd";
import { getNotes, noteByline, noteKindLabel } from "@/lib/content/notes";
import { breadcrumbJsonLd } from "@/lib/seo/jsonld";
import { ACCENTS, accentAt } from "@/lib/ui/accents";

export const metadata: Metadata = {
  title: "Sermon notes",
  description:
    "Sermon notes and key truths from Faith Experience — the teaching our answers are drawn from. Read online or download.",
  alternates: { canonical: "/notes" },
};

export default function NotesPage() {
  const notes = getNotes().filter((note) => note.kind === "sermon");
  const hasManuals = getNotes().some((note) => note.kind === "manual");
  return (
    <>
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "Home", path: "/" },
          { name: "Sermon notes", path: "/notes" },
        ])}
      />
      <SiteNav />

      <section className="mx-auto max-w-[760px] px-page pt-[clamp(56px,8vw,100px)] pb-[clamp(36px,5vw,52px)] text-center">
        <h1 className="font-serif text-[clamp(34px,5.2vw,56px)] leading-[1.14] tracking-[-0.02em] font-normal">
          Sermon notes.
        </h1>
        <p className="mx-auto mt-[22px] max-w-[32em] text-[clamp(17px,2vw,20px)] leading-relaxed text-warmgray">
          The teaching and key truths our answers draw on. Read them here or
          download them to keep.
        </p>
        {hasManuals && (
          <p className="mt-4 text-[15px] text-warmgray">
            Looking for the training manuals?{" "}
            <Link href="/learn" className="text-amber-ink">
              They&rsquo;re in Learn
            </Link>
            .
          </p>
        )}
      </section>

      <section className="px-page pb-[clamp(56px,8vw,96px)]">
        <div className="mx-auto max-w-[1080px]">
          {notes.length ? (
            <div className="grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-6">
              {notes.map((note, i) => {
                const a = ACCENTS[accentAt(i)];
                const byline = noteByline(note);
                return (
                  <article
                    key={note.slug}
                    className={`flex flex-col gap-3 rounded-xl hairline border-parchment ${a.bg} px-[30px] pt-[30px] pb-6`}
                  >
                    <p className={`text-sm ${a.ink}`}>
                      {[noteKindLabel(note.kind), byline].filter(Boolean).join(" · ")}
                    </p>
                    <h2 className="font-serif text-[25px] leading-tight font-normal text-walnut">
                      <Link href={`/notes/${note.slug}`} className="text-walnut hover:underline">
                        {note.title}
                      </Link>
                    </h2>
                    {note.summary && (
                      <p className="font-serif text-lg leading-relaxed text-warmgray">{note.summary}</p>
                    )}
                    {note.scripture.length > 0 && (
                      <p className="text-sm text-amber-ink">{note.scripture.join(" · ")}</p>
                    )}
                    <div className="mt-auto flex flex-wrap items-center gap-2 hairline-t border-parchment pt-[18px]">
                      <Link
                        href={`/notes/${note.slug}`}
                        className="flex items-center gap-2 rounded-xl hairline border-parchment bg-white px-3.5 py-2 text-sm text-warmgray hover:text-walnut"
                      >
                        <IconNotes size={17} aria-hidden />
                        Read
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
              })}
            </div>
          ) : (
            <div className="mx-auto max-w-[640px] rounded-xl hairline border-parchment bg-sage p-[clamp(28px,4vw,48px)] text-center">
              <IconNotes size={28} className="mx-auto text-sage-ink" aria-hidden />
              <p className="mx-auto mt-4 max-w-[30em] text-[17px] leading-relaxed text-sage-ink">
                Notes are on their way. In the meantime,{" "}
                <Link href="/ask" className="underline">
                  browse the questions
                </Link>
                .
              </p>
            </div>
          )}
        </div>
      </section>

      <SiteFooter />
    </>
  );
}
