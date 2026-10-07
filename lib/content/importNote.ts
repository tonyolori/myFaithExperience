/**
 * A PDF's lines into a sermon note's Markdown.
 *
 * Word and Google Docs exports keep no structure a reader can rely on: a
 * paragraph is a run of lines, a heading is a short line in a bigger or
 * bolder font, a list is lines that start with a glyph. This rebuilds that
 * structure from positions alone, because the structure matters downstream:
 * headings become the place a citation points to ("Finding Salaam's training
 * manual, 4.3.4 His Death"), and a paragraph split across a page break would
 * otherwise be two half-thoughts in two chunks.
 *
 * It is a first draft of the note, not the last word on it. The import
 * command prints what it found so the result can be read before it is
 * ingested.
 */

export interface PdfLine {
  text: string;
  /** Left edge, right edge and baseline, in PDF points (y grows upwards). */
  x: number;
  xEnd: number;
  y: number;
  size: number;
  /** Runs of text separated by a wide gap; two or more on a line is a table row. */
  cells?: number;
}

export interface PdfPage {
  number: number;
  lines: PdfLine[];
}

export interface ImportResult {
  markdown: string;
  headings: string[];
  words: number;
  /** Table-of-contents pages, left out because the headings replace them. */
  skippedPages: number[];
  /**
   * Pages that hold a table. Columns are read across, so a table's cells come
   * out interleaved; these pages need rewriting by hand.
   */
  tablePages: number[];
}

type Block =
  | { kind: "heading"; level: 2 | 3 | 4; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "list"; ordered: boolean; items: { label: string | null; text: string }[] };

const TOC_TITLE = /^(table of contents?|contents)$/i;
const TOC_ENTRY = /^\d+(\.\d+)*\.?\s+\S/;
const SECTION = /^(\d+(?:\.\d+)+)\.?\s+(\S.*)$/;
const CHAPTER = /^chapter\s+(\d+|[ivxlc]+)\.?$/i;
const BULLET = /^(?:[•●▪◦‣•●▪-]|o(?=\s))\s*/u;
const NUMBERED = /^(\d{1,2}|[a-h])[.)]\s+(?=\S)/;
const PAGE_NUMBER = /^(page\s+)?\d{1,3}(\s+of\s+\d{1,3})?$/i;
const ENDS_SENTENCE = /[.?!:;”"’)\]]$/;

function isListStart(text: string): boolean {
  return BULLET.test(text) || (NUMBERED.test(text) && !SECTION.test(text));
}

function letters(text: string): string {
  return text.replace(/[^\p{L}]/gu, "");
}

function isCapitals(text: string): boolean {
  const l = letters(text);
  return l.length >= 4 && [...l].filter((c) => c === c.toUpperCase()).length / l.length >= 0.85;
}

/** A short line in capitals: a heading, whatever its font. */
function isShouting(text: string): boolean {
  return isCapitals(text) && letters(text).length <= 80;
}

/** Joins a paragraph's lines, mending words hyphenated across a line break. */
function joinLines(lines: string[]): string {
  return lines.reduce((acc, line) => {
    if (!acc) return line;
    if (/[a-z]-$/.test(acc) && /^[a-z]/.test(line)) return acc.slice(0, -1) + line;
    return `${acc} ${line}`;
  }, "");
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/** Table-of-contents pages, and the section numbers they list. */
function findContents(pages: PdfPage[]): { pages: Set<number>; numbers: Set<string> } {
  const tocPages = new Set<number>();
  const numbers = new Set<string>();
  let inToc = false;
  for (const page of pages) {
    const texts = page.lines.map((l) => l.text).filter((t) => !PAGE_NUMBER.test(t));
    const entries = texts.filter((t) => TOC_ENTRY.test(t));
    const startsToc = texts.length > 0 && TOC_TITLE.test(texts[0]);
    const looksLikeToc =
      texts.length > 0 && entries.length / texts.length >= 0.6 && median(texts.map((t) => t.length)) < 70;
    inToc = startsToc || (inToc && looksLikeToc);
    if (!inToc) continue;
    tocPages.add(page.number);
    for (const text of texts) {
      const match = SECTION.exec(text);
      if (match) numbers.add(match[1]);
    }
  }
  return { pages: tocPages, numbers };
}

/**
 * An opening quote mark that sits a few points above its line comes out as a
 * line of its own; it belongs at the start of the line below.
 */
function attachStrayPunctuation(lines: PdfLine[]): PdfLine[] {
  const out: PdfLine[] = [];
  let carry = "";
  for (const line of lines) {
    if (!letters(line.text) && !/\d/.test(line.text) && line.text.length <= 3) {
      carry += line.text;
      continue;
    }
    out.push(carry ? { ...line, text: `${carry}${line.text}` } : line);
    carry = "";
  }
  return out;
}

/** A page's lines grouped into paragraphs by the space between them. */
function paragraphsOf(page: PdfPage): string[][] {
  const lines = attachStrayPunctuation(
    page.lines.filter((line, i, all) => !(PAGE_NUMBER.test(line.text) && (i === 0 || i === all.length - 1))),
  );
  if (!lines.length) return [];
  // The leading inside a paragraph: the lower quartile of the gaps, because a
  // page of short points can have more paragraph gaps than line gaps.
  const gaps = lines
    .slice(1)
    .map((line, i) => lines[i].y - line.y)
    .filter((gap) => gap > 8)
    .sort((a, b) => a - b);
  const lineGap = gaps[Math.floor(gaps.length / 4)] ?? 14;
  const rightEdge = Math.max(...lines.map((l) => l.xEnd));
  const leftEdge = Math.min(...lines.map((l) => l.x));
  const width = Math.max(rightEdge - leftEdge, 1);

  const isShort = (line: PdfLine) => line.xEnd - line.x < width * 0.6;
  // "(Matthew 28:19)" set against the right margin is an attribution, not prose.
  const isRightAligned = (line: PdfLine) => line.x - leftEdge > width * 0.45 && isShort(line);
  // A bigger font starts or ends a paragraph only when it is a heading, not
  // a bold lead-in run across a full line.
  const headingSized = (big: PdfLine, small: PdfLine) =>
    big.size > small.size + 1 && (isShort(big) || isShouting(big.text));

  const paragraphs: string[][] = [];
  let current: string[] = [];
  lines.forEach((line, i) => {
    const prev = lines[i - 1];
    const breakHere =
      !prev ||
      prev.y - line.y > lineGap * 1.35 ||
      prev.y - line.y < 0 || // a new column or a jump back up the page
      isListStart(line.text) ||
      CHAPTER.test(line.text) ||
      CHAPTER.test(prev.text) ||
      // "7.1.2 Get to know them: ..." starts a new numbered point after a
      // short line, or in the bigger font numbered points are set in.
      (SECTION.test(line.text) && (prev.xEnd - leftEdge < width * 0.8 || line.size > prev.size)) ||
      isRightAligned(line) ||
      isRightAligned(prev) ||
      (isShouting(prev.text) && !isShouting(line.text)) ||
      // A short line that ends a sentence ends its paragraph.
      (ENDS_SENTENCE.test(prev.text) && prev.xEnd - leftEdge < width * 0.8 && !isListStart(prev.text)) ||
      headingSized(line, prev) ||
      headingSized(prev, line);
    if (breakHere && current.length) {
      paragraphs.push(current);
      current = [];
    }
    current.push(line.text);
  });
  if (current.length) paragraphs.push(current);
  return paragraphs;
}

/**
 * Words the document itself capitalises mid-sentence more often than not:
 * Islam, Muslims, Qur’an. Shouted headings are lowered to sentence case and
 * then these are put back, so "WHO ARE MUSLIMS" reads "Who are Muslims".
 */
function properNouns(paragraphs: string[]): Map<string, string> {
  const counts = new Map<string, { upper: number; lower: number; form: string }>();
  for (const text of paragraphs) {
    if (isShouting(text)) continue;
    const words = text.split(/\s+/);
    words.forEach((raw, i) => {
      const word = raw.replace(/^[^\p{L}]+|[^\p{L}’']+$/gu, "");
      if (!word || i === 0 || /[.?!:]$/.test(words[i - 1])) return;
      const key = word.toLowerCase();
      const entry = counts.get(key) ?? { upper: 0, lower: 0, form: word };
      if (/^\p{Lu}\p{Ll}/u.test(word)) {
        entry.upper += 1;
        entry.form = word;
      } else if (/^\p{Ll}/u.test(word)) entry.lower += 1;
      counts.set(key, entry);
    });
  }
  const nouns = new Map<string, string>();
  for (const [key, { upper, lower, form }] of counts) if (upper > lower) nouns.set(key, form);
  nouns.set("i", "I");
  return nouns;
}

function sentenceCase(text: string, nouns: Map<string, string>): string {
  const lowered = text.toLowerCase().replace(/[\p{L}’']+/gu, (word) => nouns.get(word) ?? word);
  return lowered.replace(/\p{L}/u, (c) => c.toUpperCase());
}

export function pagesToMarkdown(pages: PdfPage[]): ImportResult {
  const contents = findContents(pages);
  // Before a table of contents comes the cover; its title is in the frontmatter.
  const firstContents = contents.pages.size ? Math.min(...contents.pages) : 0;
  const body = pages.filter((page) => !contents.pages.has(page.number) && !(page.number < firstContents));

  // Paragraphs across the whole document, mending ones a page break split.
  const paragraphs: string[][] = [];
  for (const page of body) {
    const onPage = paragraphsOf(page);
    const last = paragraphs[paragraphs.length - 1];
    const first = onPage[0];
    if (last && first) {
      // A paragraph that stops mid-sentence at the foot of a page carries on
      // at the top of the next, unless the next page starts something new.
      const tail = last[last.length - 1];
      const unfinished = !ENDS_SENTENCE.test(tail) && joinLines(last).length > 80;
      const startsFresh =
        isListStart(first[0]) || SECTION.test(first[0]) || CHAPTER.test(first[0]) || isShouting(first[0]);
      if (unfinished && !startsFresh) last.push(...onPage.shift()!);
    }
    paragraphs.push(...onPage);
  }

  const nouns = properNouns(paragraphs.map(joinLines));
  const blocks: Block[] = [];
  for (let i = 0; i < paragraphs.length; i++) {
    const lines = paragraphs[i];
    const text = joinLines(lines);

    const chapter = CHAPTER.exec(text);
    if (chapter) {
      const next = paragraphs[i + 1] ? joinLines(paragraphs[i + 1]) : "";
      const title = next && next.length < 80 && !SECTION.test(next) ? sentenceCase(next, nouns) : "";
      if (title) i += 1;
      blocks.push({ kind: "heading", level: 2, text: `Chapter ${chapter[1]}${title ? `: ${title.replace(/[.]$/, "")}` : ""}` });
      continue;
    }

    // A numbered line is a heading when the contents list it, or when it is
    // short and is not a "1.2 Term: explanation" paragraph.
    const section = SECTION.exec(text);
    const listed = section && contents.numbers.has(section[1]);
    const headingLike = section && text.length <= 90 && !/:\s+\S/.test(section[2]);
    if (section && text.length < 180 && (listed || headingLike)) {
      const depth = section[1].split(".").length;
      const label = isCapitals(section[2]) ? sentenceCase(section[2], nouns) : section[2];
      blocks.push({ kind: "heading", level: depth <= 2 ? 3 : 4, text: `${section[1]} ${label}`.replace(/\s*[.:]$/, "") });
      continue;
    }

    if (isShouting(text) && !/[.,;]$/.test(text) && lines.length <= 2) {
      blocks.push({ kind: "heading", level: 2, text: sentenceCase(text, nouns) });
      continue;
    }

    if (isListStart(lines[0])) {
      const ordered = !BULLET.test(lines[0]);
      const items: { label: string | null; lines: string[] }[] = [];
      for (const line of lines) {
        if (BULLET.test(line)) items.push({ label: null, lines: [line.replace(BULLET, "")] });
        else if (NUMBERED.test(line)) items.push({ label: NUMBERED.exec(line)![1], lines: [line.replace(NUMBERED, "")] });
        else items[items.length - 1].lines.push(line);
      }
      const previous = blocks[blocks.length - 1];
      // The document's own numbers are kept: a numbered point with a paragraph
      // between it and the next is still point 2, not a new list's point 1.
      const joined = items
        .map((item) => ({ label: item.label, text: joinLines(item.lines) }))
        .filter((item) => item.text);
      if (previous?.kind === "list" && previous.ordered === ordered) previous.items.push(...joined);
      else blocks.push({ kind: "list", ordered, items: joined });
      continue;
    }

    blocks.push({ kind: "paragraph", text });
  }

  const markdown = blocks
    .map((block) => {
      if (block.kind === "heading") return `${"#".repeat(block.level)} ${block.text}`;
      if (block.kind === "paragraph") return block.text;
      return block.items
        .map((item) =>
          item.label === null
            ? `- ${item.text}`
            : /^\d+$/.test(item.label)
              ? `${item.label}. ${item.text}`
              : `- (${item.label}) ${item.text}`,
        )
        .join("\n");
    })
    .join("\n\n");

  return {
    markdown: `${markdown}\n`,
    headings: blocks.flatMap((b) => (b.kind === "heading" ? [`${"#".repeat(b.level)} ${b.text}`] : [])),
    words: markdown.split(/\s+/).filter((w) => /\p{L}/u.test(w)).length,
    skippedPages: [...contents.pages],
    tablePages: body
      .filter((page) => page.lines.filter((line) => (line.cells ?? 1) >= 2).length >= 3)
      .map((page) => page.number),
  };
}

/** "FS TRAINING MANUAL" → "fs-training-manual". */
export function slugForNote(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/['’]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60)
      .replace(/-+$/, "") || "note"
  );
}
