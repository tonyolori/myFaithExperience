import type { PdfLine, PdfPage } from "@/lib/content/importNote";

/**
 * A PDF's text as positioned lines, page by page. Only the local import
 * script uses this, so `unpdf` is a dev dependency and never ships to the
 * site.
 */

interface TextItem {
  str: string;
  hasEOL: boolean;
  transform: number[];
  width: number;
  height: number;
}

export interface PdfDocument {
  title: string | null;
  pages: PdfPage[];
}

export async function readPdf(bytes: Uint8Array): Promise<PdfDocument> {
  const { getDocumentProxy } = await import("unpdf");
  // verbosity 0: pdf.js otherwise prints font-hinting warnings no one can act on.
  const pdf = await getDocumentProxy(bytes, { verbosity: 0 });
  const meta = (await pdf.getMetadata().catch(() => null)) as { info?: { Title?: unknown } } | null;
  const title = typeof meta?.info?.Title === "string" && meta.info.Title.trim() ? meta.info.Title.trim() : null;

  const pages: PdfPage[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const content = await page.getTextContent();
    const items = (content.items as unknown[]).filter((item): item is TextItem => typeof (item as TextItem).str === "string");
    pages.push({ number: n, lines: toLines(items) });
  }
  return { title, pages };
}

/**
 * Items sharing a baseline become one line, left to right. A space is put
 * between two items only when the PDF left a gap and neither side has one.
 */
function toLines(items: TextItem[]): PdfLine[] {
  const rows = new Map<number, TextItem[]>();
  for (const item of items) {
    if (!item.str) continue;
    const y = Math.round(item.transform[5]);
    // Superscripts and slightly offset runs sit within a couple of points.
    const key = [...rows.keys()].find((existing) => Math.abs(existing - y) <= 2) ?? y;
    rows.set(key, [...(rows.get(key) ?? []), item]);
  }
  return [...rows.entries()]
    .sort(([a], [b]) => b - a)
    .map(([y, row]) => {
      row.sort((a, b) => a.transform[4] - b.transform[4]);
      let text = "";
      let end = -Infinity;
      let cells = 0;
      // Gaps are measured between visible runs: PDFs often bridge a table's
      // column gap with one wide space.
      let inkEnd = -Infinity;
      for (const item of row) {
        const x = item.transform[4];
        if (item.str.trim()) {
          if (cells === 0 || x - inkEnd > 18) cells += 1;
          inkEnd = x + item.width;
        }
        if (text && !/\s$/.test(text) && !/^\s/.test(item.str) && x - end > 1.5) text += " ";
        text += item.str;
        end = x + item.width;
      }
      const visible = row.filter((item) => item.str.trim());
      return {
        text: text.replace(/\s+/g, " ").trim(),
        x: Math.round(visible[0]?.transform[4] ?? row[0].transform[4]),
        xEnd: Math.round(end),
        y,
        size: Math.round(Math.max(...visible.map((item) => item.height), 0)),
        cells,
      };
    })
    .filter((line) => line.text);
}
