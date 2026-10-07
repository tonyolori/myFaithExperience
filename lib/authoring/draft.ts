import { checkLicence, type LicenceViolation } from "@/lib/retrieval/licence";
import { type RetrievedChunk, type Source, isQuotable } from "@/lib/retrieval/types";
import { countWords } from "@/lib/retrieval/text";
import { chunkHeading, citationKey } from "./prompt";

/**
 * Turning a model's reply into a draft file.
 *
 * Everything the file says about where a claim came from is built here, from
 * the chunks that were in the prompt. The model supplies prose and labels;
 * it never supplies a citation. A label that does not resolve is a defect,
 * not a formatting quirk, and the draft is written with a warning on it and
 * the command exits non-zero.
 */

export const MIN_WORDS = 300;
export const MAX_WORDS = 600;

export type Verdict = "answered" | "not-in-sources";

export interface ParsedDraft {
  verdict: Verdict;
  title: string;
  topics: string[];
  answer: string;
  furtherReading: string[];
}

export class DraftParseError extends Error {
  constructor(missing: string | null) {
    super(
      missing === null
        ? "The model's reply was empty. With a reasoning model this usually means its output budget ran out while it was still thinking."
        : `The model's reply was missing <${missing}>. Expected the tags the prompt asks for.`,
    );
    this.name = "DraftParseError";
  }
}

function tag(text: string, name: string): string | null {
  const match = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, "i").exec(text);
  return match ? match[1].trim() : null;
}

/**
 * Strips the markdown a chattier model reaches for. The prompt forbids all of
 * it; DeepSeek's default register is listier than this voice wants, and the
 * draft has to read as prose either way.
 */
export function tidyAnswer(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/^\s*(?:#{1,6}\s+|[-*•]\s+|\d+[.)]\s+)/, "").trim())
    .join("\n")
    .replace(/\*\*|__|(?<!\w)[*_](?=\w)|(?<=\w)[*_](?!\w)/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function parseDraft(text: string): ParsedDraft {
  if (!text.trim()) throw new DraftParseError(null);
  const answer = tag(text, "answer");
  if (answer === null) throw new DraftParseError("answer");
  const title = tag(text, "title");
  if (title === null) throw new DraftParseError("title");
  const verdict = tag(text, "verdict")?.toLowerCase() === "not-in-sources" ? "not-in-sources" : "answered";
  const topics = (tag(text, "topics") ?? "")
    .split(",")
    .map((topic) => topic.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 4);
  const furtherReading = (tag(text, "further-reading") ?? "")
    .split("\n")
    .map((line) => line.replace(/^\s*[-*]\s*/, "").trim())
    .filter(Boolean);
  return { verdict, title: title.replace(/\s+/g, " ").trim(), topics, answer: tidyAnswer(answer), furtherReading };
}

export interface CitationReport {
  /** Labels the answer used, in order of first appearance. */
  used: string[];
  /** Labels that match no retrieved passage. Each one is a defect. */
  unknown: string[];
  valid: boolean;
  reason: string | null;
}

/**
 * Every `[S1]` in the answer has to resolve to a passage that was in the
 * prompt, and an answered question has to rest on at least one of them.
 */
export function checkCitations(
  draft: ParsedDraft,
  citations: Map<string, RetrievedChunk>,
): CitationReport {
  const used: string[] = [];
  for (const match of draft.answer.matchAll(/\[(S\d+)\]/g)) {
    if (!used.includes(match[1])) used.push(match[1]);
  }
  const unknown = used.filter((key) => !citations.has(key));
  if (unknown.length) {
    return { used, unknown, valid: false, reason: `cites ${unknown.join(", ")}, which no retrieved passage answers to` };
  }
  if (draft.verdict === "answered" && !used.length) {
    return { used, unknown, valid: false, reason: "answers the question but cites nothing" };
  }
  return { used, unknown, valid: true, reason: null };
}

/**
 * Further reading may name books the model was given no text from, so it may
 * say nothing about where in them anything is: a chapter or page number there
 * can only have come from the model's memory. Each offending line is returned.
 */
const LOCATION = /\b(?:chapters?|ch\.|sections?|pages?|pp?\.)\s*[\divxlc]+\b/i;

export function ungroundedLocations(draft: ParsedDraft): string[] {
  return draft.furtherReading.filter((line) => LOCATION.test(line));
}

export interface DraftResult {
  draft: ParsedDraft;
  citations: CitationReport;
  /** Further-reading lines that name a chapter or page nobody supplied. */
  locations: string[];
  licence: LicenceViolation[];
  words: number;
  /** Slugs of the sources actually cited, for the frontmatter. */
  sources: string[];
  valid: boolean;
}

export function reviewDraft(
  draft: ParsedDraft,
  chunks: RetrievedChunk[],
  citations: Map<string, RetrievedChunk>,
  sources: Pick<Source, "slug" | "quoteMaxWords">[] = [],
): DraftResult {
  const citationReport = checkCitations(draft, citations);
  const licence = checkLicence(draft.answer, chunks, sources);
  const cited = citationReport.used
    .map((key) => citations.get(key)?.sourceSlug)
    .filter((slug): slug is string => Boolean(slug));
  const locations = ungroundedLocations(draft);
  return {
    draft,
    citations: citationReport,
    locations,
    licence,
    words: countWords(draft.answer),
    sources: [...new Set(cited)].sort(),
    valid: citationReport.valid && licence.length === 0 && locations.length === 0,
  };
}

/** A filename from a question: lower case, hyphens, no trailing punctuation. */
export function slugFor(question: string, maxLength = 60): string {
  const base = question
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (base.length <= maxLength) return base || "question";
  return base.slice(0, maxLength).replace(/-[^-]*$/, "").replace(/-+$/, "") || base.slice(0, maxLength);
}

export interface RenderOptions {
  question: string;
  result: DraftResult;
  citations: Map<string, RetrievedChunk>;
  provider: string;
  model: string;
  draftedAt: Date;
}

function yamlString(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function yamlList(name: string, items: string[]): string[] {
  return items.length ? [`${name}:`, ...items.map((item) => `  - ${item}`)] : [`${name}: []`];
}

/**
 * One cited passage, as the published page needs it: which source, where in
 * it, and, for scripture only, the verses themselves, so a reader sees what
 * an answer leans on without leaving the page. Prose passages are named, not
 * copied: the page links to the sermon note or the public edition instead.
 */
export function citationFrontmatter(key: string, chunk: RetrievedChunk): string[] {
  const lines = [
    `  - key: ${key}`,
    `    source: ${chunk.sourceSlug}`,
    `    title: ${yamlString(chunk.sourceTitle)}`,
  ];
  if (chunk.sourceAuthor) lines.push(`    author: ${yamlString(chunk.sourceAuthor)}`);
  if (chunk.ref) lines.push(`    ref: ${yamlString(chunk.ref)}`);
  if (chunk.chapter) lines.push(`    chapter: ${yamlString(chunk.chapter)}`);
  if (chunk.section) lines.push(`    section: ${yamlString(chunk.section)}`);
  lines.push(`    licence: ${chunk.licence}`);
  const isScripture = chunk.book !== null && chunk.verseStart !== null;
  if (isScripture && isQuotable(chunk.licence)) {
    lines.push(`    text: ${yamlString(chunk.text.replace(/\s+/g, " ").trim())}`);
  }
  return lines;
}

function yamlCitations(used: string[], citations: Map<string, RetrievedChunk>): string[] {
  const resolved = used.flatMap((key) => {
    const chunk = citations.get(key);
    return chunk ? [citationFrontmatter(key, chunk)] : [];
  });
  return resolved.length ? ["citations:", ...resolved.flat()] : ["citations: []"];
}

/**
 * The MDX file. `reviewed: false` is the gate: `npm run build` refuses to
 * publish anything carrying it, so nothing reaches the site unread.
 *
 * The Sources block lists citations, not text. A draft is a working file, but
 * it is also one `reviewed: true` away from being published, and a block of
 * quoted passages in it would be published with it. The one exception is
 * scripture, whose verses go in the `citations` frontmatter on purpose: the
 * published page shows them beside the answer, and the reviewer reads them
 * there first.
 */
export function renderMdx(options: RenderOptions): string {
  const { result, citations, question } = options;
  const { draft } = result;
  const frontmatter = [
    "---",
    `title: ${yamlString(draft.title)}`,
    `question: ${yamlString(question)}`,
    ...yamlList("topics", draft.topics),
    ...yamlList("sources", result.sources),
    ...yamlCitations(result.citations.used, citations),
    `provider: ${options.provider}`,
    `model: ${options.model}`,
    `draftedAt: ${options.draftedAt.toISOString()}`,
    "reviewed: false",
    "---",
  ].join("\n");

  const banner = [
    "> **Unreviewed draft.** Written by `npm run authoring` from the passages listed below,",
    "> and read by nobody. Check every citation against the passage it names, edit the prose,",
    `> then set \`reviewed: true\`. Until then \`npm run build\` refuses to publish this file.`,
  ].join("\n");

  const problems = [
    ...(result.citations.valid ? [] : [`> **Citation problem:** this draft ${result.citations.reason}.`]),
    ...result.licence.map((violation) => `> **Licence problem (${violation.kind}):** ${violation.detail}`),
    ...result.locations.map(
      (line) => `> **Ungrounded detail:** further reading gives a chapter or page nobody supplied: "${line}"`,
    ),
    ...(result.words < MIN_WORDS || result.words > MAX_WORDS
      ? [`> **Length:** ${result.words} words; the voice guide asks for ${MIN_WORDS}–${MAX_WORDS}.`]
      : []),
    ...(draft.verdict === "not-in-sources"
      ? ["> **Declined:** the model judged that the retrieved passages do not answer this question."]
      : []),
  ];

  const sourceLines = result.citations.used.map((key) => {
    const chunk = citations.get(key);
    return chunk ? `- [${key}] ${chunkHeading(chunk)}` : `- [${key}] unresolved`;
  });

  return [
    frontmatter,
    "",
    banner,
    ...(problems.length ? ["", problems.join("\n")] : []),
    "",
    draft.answer,
    "",
    "## Sources",
    "",
    sourceLines.length ? sourceLines.join("\n") : "_Nothing was cited._",
    ...(draft.furtherReading.length
      ? ["", "## Further reading", "", draft.furtherReading.map((line) => `- ${line}`).join("\n")]
      : []),
    "",
  ].join("\n");
}

export { citationKey };
