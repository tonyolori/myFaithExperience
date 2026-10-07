import Link from "next/link";
import { IconBook2, IconDownload, IconExternalLink, IconNotes } from "@tabler/icons-react";
import { noteKindLabel } from "@/lib/content/notes";
import type { QuestionCitation } from "@/lib/content/questions";

/**
 * "Where this comes from": one entry per cited passage, numbered to match
 * the markers in the answer. Scripture shows its verses; a sermon note links
 * to the note and its download; a book links to its public edition.
 */
export default function SourceList({ citations }: { citations: QuestionCitation[] }) {
  if (!citations.length) return null;
  return (
    <ol className="flex flex-col gap-4">
      {citations.map((c) => (
        <li
          key={c.key}
          id={`source-${c.number}`}
          className="scroll-mt-6 rounded-xl hairline border-parchment bg-white px-5 py-[18px]"
        >
          <div className="flex items-start gap-3.5">
            <span className="mt-0.5 flex h-6 min-w-6 items-center justify-center rounded-md bg-amber px-1.5 text-[13px] text-amber-ink">
              {c.number}
            </span>
            <div className="min-w-0 flex-1">
              {c.note ? (
                <NoteSource citation={c} />
              ) : c.sourceTitle ? (
                <BookSource citation={c} />
              ) : (
                <p className="text-[15px] leading-relaxed text-walnut">{c.label}</p>
              )}
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}

function NoteSource({ citation }: { citation: QuestionCitation }) {
  const note = citation.note!;
  const href = `/notes/${note.slug}${note.anchor ? `#${note.anchor}` : ""}`;
  return (
    <>
      <p className="flex items-center gap-1.5 text-[13px] text-sage-ink">
        <IconNotes size={15} aria-hidden />
        {noteKindLabel(note.kind)}
      </p>
      <p className="mt-1 font-serif text-[18px] leading-snug text-walnut">{note.title}</p>
      {citation.ref && citation.ref !== note.title && (
        <p className="mt-0.5 text-[14px] text-warmgray">{citation.ref.replace(`${note.title}, `, "")}</p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Link
          href={href}
          className="flex items-center gap-1.5 rounded-xl hairline border-parchment bg-sage px-3 py-1.5 text-[14px] text-sage-ink hover:bg-sage-sel"
        >
          <IconNotes size={15} aria-hidden />
          Read the notes
        </Link>
        <a
          href={`/notes/${note.slug}/download`}
          download
          className="flex items-center gap-1.5 rounded-xl hairline border-parchment bg-white px-3 py-1.5 text-[14px] text-warmgray hover:text-walnut"
        >
          <IconDownload size={15} aria-hidden />
          Download
        </a>
      </div>
    </>
  );
}

function BookSource({ citation }: { citation: QuestionCitation }) {
  const heading = citation.ref ?? citation.sourceTitle;
  const byline = [citation.ref ? citation.sourceTitle : null, citation.author].filter(Boolean).join(" · ");
  return (
    <>
      <p className="flex items-center gap-1.5 text-[13px] text-lavender-ink">
        <IconBook2 size={15} aria-hidden />
        {citation.text ? "Scripture" : "From the library"}
      </p>
      <p className="mt-1 font-serif text-[18px] leading-snug text-walnut">{heading}</p>
      {byline && <p className="mt-0.5 text-[14px] text-warmgray">{byline}</p>}
      {citation.text && (
        <blockquote className="mt-3 rounded-xl bg-linen px-4 py-3 font-serif text-[16px] italic leading-relaxed text-walnut">
          {citation.text}
        </blockquote>
      )}
      {citation.url && (
        <a
          href={citation.url}
          rel="noopener noreferrer"
          className="mt-3 inline-flex items-center gap-1.5 text-[14px] text-warmgray hover:text-walnut"
        >
          <IconExternalLink size={15} aria-hidden />
          Read the free edition
        </a>
      )}
    </>
  );
}
