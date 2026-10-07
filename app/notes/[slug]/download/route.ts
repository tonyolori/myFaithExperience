import fs from "node:fs";
import { getNote, getNotes, noteAsText } from "@/lib/content/notes";
import { SITE_URL } from "@/lib/seo/jsonld";

/**
 * GET /notes/<slug>/download — the note to keep.
 *
 * The original file when the note names one in content/notes/files/ (a PDF
 * or Word document, say); otherwise the note as plain text, which opens on
 * any phone. Built once at build time, like the pages: notes are content.
 */

export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
  return getNotes().map((note) => ({ slug: note.slug }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const note = getNote(slug);
  if (!note) return new Response("Not found", { status: 404 });

  const body = note.download.path
    ? new Uint8Array(fs.readFileSync(note.download.path))
    : noteAsText(note, SITE_URL);
  return new Response(body, {
    headers: {
      "Content-Type": note.download.contentType,
      "Content-Disposition": `attachment; filename="${note.download.filename}"`,
      "Cache-Control": "public, max-age=3600",
    },
  });
}
