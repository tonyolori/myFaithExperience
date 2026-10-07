/**
 * Just enough Markdown for sermon notes: headings, paragraphs, lists, quotes,
 * rules, bold, italics and links. Parsed into data and rendered as React
 * elements by components/content/Markdown.tsx, so no HTML string ever reaches
 * the page and no Markdown dependency ships to the browser.
 *
 * Anything it doesn't recognise is kept as plain text, never dropped: a note
 * that uses a table reads as its raw lines rather than losing them.
 */

export type Block =
  | { kind: "heading"; level: 2 | 3 | 4; text: string; id: string }
  | { kind: "paragraph"; text: string }
  | { kind: "list"; ordered: boolean; start: number; items: string[] }
  | { kind: "quote"; text: string }
  | { kind: "rule" };

export type Inline =
  | { kind: "text"; text: string }
  | { kind: "strong"; children: Inline[] }
  | { kind: "em"; children: Inline[] }
  | { kind: "link"; href: string; children: Inline[] };

/** "Key truths" → "key-truths". Also how a citation links into a note. */
export function headingId(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/['’]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "section"
  );
}

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const LIST_ITEM = /^\s{0,3}([-*+]|\d+[.)])\s+(.*)$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;
const RULE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;

export function parseMarkdown(markdown: string): Block[] {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  const usedIds = new Map<string, number>();
  let paragraph: string[] = [];
  let quote: string[] = [];
  let list: { ordered: boolean; start: number; items: string[] } | null = null;

  const flush = () => {
    if (paragraph.length) blocks.push({ kind: "paragraph", text: paragraph.join(" ") });
    if (quote.length) blocks.push({ kind: "quote", text: quote.join(" ").trim() });
    if (list) blocks.push({ kind: "list", ...list });
    paragraph = [];
    quote = [];
    list = null;
  };

  for (const line of lines) {
    if (!line.trim()) {
      flush();
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      flush();
      const text = heading[2].trim();
      // The page title is the note's own h1, so a note's headings start at h2.
      const level = Math.min(Math.max(heading[1].length, 2), 4) as 2 | 3 | 4;
      const base = headingId(text);
      const seen = usedIds.get(base) ?? 0;
      usedIds.set(base, seen + 1);
      blocks.push({ kind: "heading", level, text, id: seen ? `${base}-${seen + 1}` : base });
      continue;
    }
    if (RULE.test(line)) {
      flush();
      blocks.push({ kind: "rule" });
      continue;
    }
    const item = LIST_ITEM.exec(line);
    if (item) {
      const ordered = /\d/.test(item[1]);
      if (!list || list.ordered !== ordered || paragraph.length || quote.length) {
        flush();
        list = { ordered, start: ordered ? Number.parseInt(item[1], 10) : 1, items: [] };
      }
      list.items.push(item[2].trim());
      continue;
    }
    const quoted = QUOTE.exec(line);
    if (quoted && !list && !paragraph.length) {
      quote.push(quoted[1]);
      continue;
    }
    if (list && /^\s+\S/.test(line)) {
      // An indented line continues the list item above it.
      list.items[list.items.length - 1] += ` ${line.trim()}`;
      continue;
    }
    if (quote.length) {
      quote.push(line.trim());
      continue;
    }
    if (list) flush();
    paragraph.push(line.trim());
  }
  flush();
  return blocks;
}

/** Links that may be rendered: the web, mail, and this site. */
function safeHref(href: string): string | null {
  if (/^(https?:|mailto:)/i.test(href)) return href;
  if (href.startsWith("/") && !href.startsWith("//")) return href;
  if (href.startsWith("#")) return href;
  return null;
}

const INLINE = /\*\*(.+?)\*\*|__(.+?)__|(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])|(?<!\w)_(?!\s)(.+?)(?<!\s)_(?!\w)|\[([^\]]+)\]\(([^)\s]+)\)/g;

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    const index = match.index ?? 0;
    if (index > last) out.push({ kind: "text", text: text.slice(last, index) });
    const [whole, bold1, bold2, em1, em2, linkText, href] = match;
    if (bold1 ?? bold2) {
      out.push({ kind: "strong", children: parseInline(bold1 ?? bold2) });
    } else if (em1 ?? em2) {
      out.push({ kind: "em", children: parseInline(em1 ?? em2) });
    } else {
      const safe = safeHref(href);
      out.push(
        safe
          ? { kind: "link", href: safe, children: parseInline(linkText) }
          : { kind: "text", text: whole },
      );
    }
    last = index + whole.length;
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) });
  return out;
}
