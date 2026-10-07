import fs from "node:fs";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import matter from "gray-matter";
import {
  type ChunkDraft,
  DEFAULT_SCRIPTURE_TARGET_TOKENS,
  DEFAULT_TARGET_TOKENS,
  chunkProse,
  chunkScripture,
  parseVerses,
} from "./chunk";
import { EpubError, readEpub } from "./epub";
import type { Embedder } from "./embed";
import type { ManifestSource } from "./manifest";
import { estimateTokens, normaliseWhitespace, sha256 } from "./text";

/**
 * Ingest: manifest entry in, chunks with vectors out.
 *
 * Three properties matter more than speed here.
 *
 * Idempotent. Chunking is deterministic, so (source_id, ordinal) identifies a
 * chunk across runs. Re-ingesting a source replaces its chunks; it never
 * duplicates them, and chunks that fell off the end of a shortened text are
 * deleted.
 *
 * Resumable. The checkpoint is the database itself: a chunk whose fingerprint
 * and embedding model already match is skipped. A run that dies two hours
 * into a long book picks up where it stopped, with no local state to go stale.
 *
 * Refusing. A text that is not in the manifest, or that is marked
 * reference-only, does not get ingested. That check is here, in the database
 * constraints, and in the CLI, because it is the one mistake that cannot be
 * undone by editing a file.
 */

const TEXT_EXTENSIONS = new Set([".txt", ".md", ".markdown", ".mdx", ".text"]);
const FRONTMATTER_EXTENSIONS = new Set([".md", ".markdown", ".mdx"]);
const EPUB_EXTENSIONS = new Set([".epub"]);
export const DEFAULT_BATCH_SIZE = 32;

export class IngestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IngestError";
  }
}

export interface IngestSummary {
  slug: string;
  files: string[];
  chunks: number;
  tokens: number;
  embedded: number;
  reused: number;
  deleted: number;
  skippedLines: number;
  model: string;
  ms: number;
}

/** Files that belong to a source, in a stable order so ordinals are stable. */
export function sourceFiles(source: ManifestSource, root = process.cwd()): string[] {
  if (!source.path) return [];
  const target = path.resolve(root, "sources", source.path);
  let stat: fs.Stats;
  try {
    stat = fs.statSync(target);
  } catch {
    throw new IngestError(
      `${source.slug}: nothing at ${target}. The manifest says the text lives there.`,
    );
  }
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (isReadable(full)) found.push(full);
    }
  };
  if (stat.isDirectory()) walk(target);
  else if (isReadable(target)) found.push(target);
  // Our own folders can be legitimately empty: no sermon notes written yet,
  // or the last one taken down (which then deletes its chunks). A bought or
  // downloaded book with no text is a wrong path, and stays an error.
  if (!found.length && source.licence === "own" && stat.isDirectory()) return [];
  if (!found.length) {
    throw new IngestError(
      `${source.slug}: no .txt, .md or .epub files under ${target}.`,
    );
  }
  return found;
}

/**
 * A leading underscore marks a file as not text: `_template.md` in
 * content/notes is a starting point to copy, not a note to retrieve.
 */
function isReadable(file: string): boolean {
  if (path.basename(file).startsWith("_")) return false;
  const ext = path.extname(file).toLowerCase();
  return TEXT_EXTENSIONS.has(ext) || EPUB_EXTENSIONS.has(ext);
}

/** One source's text, files concatenated in name order. */
export function readSourceText(files: string[]): string {
  return files
    .map((file) => {
      const ext = path.extname(file).toLowerCase();
      if (EPUB_EXTENSIONS.has(ext)) {
        try {
          return readEpub(fs.readFileSync(file)).text;
        } catch (err) {
          if (err instanceof EpubError) throw new IngestError(`${path.basename(file)}: ${err.message}`);
          throw err;
        }
      }
      const raw = fs.readFileSync(file, "utf8");
      if (!FRONTMATTER_EXTENSIONS.has(ext)) return normaliseWhitespace(raw);
      // Our own prayers and notes carry frontmatter. The title becomes a
      // heading so the chunk keeps it; the rest of the metadata is not prose
      // and has no business being retrieved or quoted.
      const { data, content } = matter(raw);
      const title = typeof data.title === "string" ? data.title.trim() : "";
      return normaliseWhitespace(title ? `# ${title}\n\n${demoteHeadings(content)}` : content);
    })
    .join("\n\n");
}

/**
 * Under a frontmatter title, the file's own `#` and `##` become sections.
 * Otherwise a sermon note's "## Key truths" would open a new chapter and its
 * chunks would be cited as "Key truths" with the note's title gone, and the
 * site could not tell which note to link the reader to.
 */
export function demoteHeadings(content: string): string {
  return content.replace(/^#{1,2}(?=\s)/gm, "###");
}

export interface Drafts {
  drafts: ChunkDraft[];
  /** Lines a verse file offered that were not verses. Reported, never guessed at. */
  skippedLines: number;
}

export function buildDrafts(source: ManifestSource, text: string): Drafts {
  if (source.format === "verses") {
    const { verses, skipped } = parseVerses(text, source.book ?? undefined);
    if (!verses.length) {
      throw new IngestError(
        `${source.slug} is declared as verse-per-line text but no verses were found. Expected lines like "Philippians 4:6 In nothing be anxious...".`,
      );
    }
    return {
      drafts: chunkScripture(verses, {
        targetTokens: source.targetTokens ?? DEFAULT_SCRIPTURE_TARGET_TOKENS,
      }),
      skippedLines: skipped,
    };
  }
  return {
    drafts: chunkProse(text, {
      targetTokens: source.targetTokens ?? DEFAULT_TARGET_TOKENS,
      overlapRatio: source.overlapRatio ?? undefined,
    }),
    skippedLines: 0,
  };
}

/**
 * What actually gets embedded: the chunk text under a heading line naming
 * the source and the position. A passage of a psalm does not contain the
 * word "Psalms", and a letter does not contain "Letter 4", so without this a
 * question about either has only the prose to match against.
 *
 * The stored `text` stays clean — quotations are checked against it — and the
 * fingerprint covers this whole string, so editing a title re-embeds the book.
 */
export function embedInput(source: ManifestSource, draft: ChunkDraft): string {
  const position = draft.ref ?? ([draft.chapter, draft.section].filter(Boolean).join(", ") || null);
  const heading = [source.title, position].filter(Boolean).join(" — ");
  return heading ? `${heading}\n\n${draft.text}` : draft.text;
}

export interface ExistingChunk {
  ordinal: number;
  text_sha: string;
  embed_model: string | null;
}

export interface IngestPlan {
  /** Chunks that need a vector computed. */
  toEmbed: ChunkDraft[];
  /** Chunks whose vector is still good; only their metadata is rewritten. */
  toReuse: ChunkDraft[];
  /** Ordinals that exist in the database but not in the new chunking. */
  toDelete: number[];
}

/**
 * Decides what this run has to do. Pure, so the interesting case — a re-run
 * after a failure halfway through a book — is a unit test rather than a
 * two-hour experiment.
 */
export function planIngest(
  drafts: ChunkDraft[],
  existing: ExistingChunk[],
  options: { model: string; fingerprints: Map<number, string>; reembed?: boolean },
): IngestPlan {
  const byOrdinal = new Map(existing.map((row) => [row.ordinal, row]));
  const toEmbed: ChunkDraft[] = [];
  const toReuse: ChunkDraft[] = [];
  drafts.forEach((draft) => {
    const row = byOrdinal.get(draft.ordinal);
    const unchanged =
      !options.reembed &&
      row !== undefined &&
      row.text_sha === options.fingerprints.get(draft.ordinal) &&
      row.embed_model === options.model;
    if (unchanged) toReuse.push(draft);
    else toEmbed.push(draft);
  });
  const wanted = new Set(drafts.map((d) => d.ordinal));
  const toDelete = existing.map((row) => row.ordinal).filter((ordinal) => !wanted.has(ordinal));
  return { toEmbed, toReuse, toDelete };
}

/** Rows per request. PostgREST stops at `max_rows` (1,000 in supabase/config.toml). */
export const PAGE_SIZE = 1000;

/**
 * Every row, one page at a time. A single select returns at most 1,000 rows,
 * so reading a 6,830-chunk Bible in one request silently sees the first
 * 1,000: chunks past that are never reused and stale ones are never deleted.
 * That happened, on Spurgeon, before this function existed.
 */
export async function readAllPages<T>(
  fetchPage: (from: number, to: number) => Promise<T[]>,
  pageSize = PAGE_SIZE,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const page = await fetchPage(from, from + pageSize - 1);
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

export interface IngestDeps {
  client: SupabaseClient;
  embedder: Embedder;
  log?: (line: string) => void;
  now?: () => Date;
}

export interface IngestOptions {
  root?: string;
  reembed?: boolean;
  batchSize?: number;
}

async function failOn<T>(label: string, result: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await result;
  if (error) throw new IngestError(`${label}: ${error.message}`);
  return data;
}

/** Writes the manifest entry to `sources` and returns its id. */
export async function upsertSource(source: ManifestSource, client: SupabaseClient): Promise<string> {
  const row = {
    slug: source.slug,
    title: source.title,
    author: source.author,
    licence: source.licence,
    year: source.year,
    url: source.url,
    notes: source.notes,
    is_scripture: source.isScripture,
    quote_max_words: source.quoteMaxWords,
  };
  const data = await failOn(
    `writing source ${source.slug}`,
    client.from("sources").upsert(row, { onConflict: "slug" }).select("id").single(),
  );
  return (data as { id: string }).id;
}

/**
 * Ingests one source. Embeddings are computed and written in batches, so the
 * work already done survives a failure; the summary is what the CLI prints.
 */
export async function ingestSource(
  source: ManifestSource,
  deps: IngestDeps,
  options: IngestOptions = {},
): Promise<IngestSummary> {
  if (source.licence === "reference-only") {
    throw new IngestError(
      `${source.slug} is reference-only. In-copyright books are never ingested; they exist as a title to point at.`,
    );
  }
  const started = Date.now();
  const log = deps.log ?? (() => {});
  const batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE;
  const root = options.root ?? process.cwd();

  const files = sourceFiles(source, root);
  const text = readSourceText(files);
  const { drafts, skippedLines } = buildDrafts(source, text);
  log(`${source.slug}: ${files.length} file(s), ${drafts.length} chunks`);

  const oversized = drafts.filter((d) => d.tokenCount > deps.embedder.maxInputTokens);
  if (oversized.length) {
    log(
      `  warning: ${oversized.length} chunk(s) exceed ${deps.embedder.model}'s ${deps.embedder.maxInputTokens}-token window and will be truncated by the model. Lower targetTokens for this source.`,
    );
  }

  const sourceId = await upsertSource(source, deps.client);
  const inputs = new Map(drafts.map((draft) => [draft.ordinal, embedInput(source, draft)]));
  const fingerprints = new Map<number, string>();
  for (const [ordinal, input] of inputs) fingerprints.set(ordinal, await sha256(input));

  const existing = await readAllPages<ExistingChunk>(async (from, to) =>
    ((await failOn(
      `reading existing chunks for ${source.slug}`,
      deps.client
        .from("chunks")
        .select("ordinal, text_sha, embed_model")
        .eq("source_id", sourceId)
        .order("ordinal")
        .range(from, to),
    )) as ExistingChunk[] | null) ?? [],
  );

  const plan = planIngest(drafts, existing, {
    model: deps.embedder.model,
    fingerprints,
    reembed: options.reembed,
  });

  // Metadata-only rows first: no embedding column in the payload, so the
  // vectors these chunks already have are left alone.
  for (const batch of batched(plan.toReuse, batchSize)) {
    await failOn(
      `updating ${source.slug}`,
      deps.client
        .from("chunks")
        .upsert(batch.map((draft) => chunkRow(draft, source, sourceId, fingerprints.get(draft.ordinal)!)), {
          onConflict: "source_id,ordinal",
        }),
    );
  }

  let embedded = 0;
  for (const batch of batched(plan.toEmbed, batchSize)) {
    const vectors = await deps.embedder.embed(
      batch.map((draft) => inputs.get(draft.ordinal)!),
      "passage",
    );
    await failOn(
      `writing chunks for ${source.slug}`,
      deps.client.from("chunks").upsert(
        batch.map((draft, i) => ({
          ...chunkRow(draft, source, sourceId, fingerprints.get(draft.ordinal)!),
          embedding: vectors[i],
          embed_model: deps.embedder.model,
        })),
        { onConflict: "source_id,ordinal" },
      ),
    );
    embedded += batch.length;
    log(`  embedded ${embedded}/${plan.toEmbed.length}`);
  }

  if (plan.toDelete.length) {
    await failOn(
      `removing stale chunks from ${source.slug}`,
      deps.client.from("chunks").delete().eq("source_id", sourceId).in("ordinal", plan.toDelete),
    );
  }

  const now = (deps.now ?? (() => new Date()))();
  await failOn(
    `marking ${source.slug} ingested`,
    deps.client
      .from("sources")
      .update({
        embed_model: deps.embedder.model,
        embed_dim: deps.embedder.dim,
        ingested_at: now.toISOString(),
      })
      .eq("id", sourceId),
  );

  return {
    slug: source.slug,
    files: files.map((file) => path.relative(root, file)),
    chunks: drafts.length,
    tokens: drafts.reduce((sum, draft) => sum + draft.tokenCount, 0),
    embedded,
    reused: plan.toReuse.length,
    deleted: plan.toDelete.length,
    skippedLines,
    model: deps.embedder.model,
    ms: Date.now() - started,
  };
}

function chunkRow(draft: ChunkDraft, source: ManifestSource, sourceId: string, textSha: string) {
  return {
    source_id: sourceId,
    ordinal: draft.ordinal,
    chapter: draft.chapter,
    section: draft.section,
    book: draft.book,
    chapter_num: draft.chapterNum,
    verse_start: draft.verseStart,
    verse_end: draft.verseEnd,
    ref: draft.ref,
    text: draft.text,
    token_count: draft.tokenCount ?? estimateTokens(draft.text),
    text_sha: textSha,
    // The trigger overwrites this with the source's licence; it is sent
    // because the column is NOT NULL, not because the client decides it.
    licence: source.licence,
  };
}

function* batched<T>(items: T[], size: number): Generator<T[]> {
  for (let i = 0; i < items.length; i += size) yield items.slice(i, i + size);
}

/** Records an in-copyright book as metadata. It gets no chunks, ever. */
export async function upsertPointerSource(
  source: ManifestSource,
  client: SupabaseClient,
): Promise<void> {
  if (source.licence !== "reference-only") {
    throw new IngestError(`${source.slug} is not reference-only.`);
  }
  await upsertSource(source, client);
}
