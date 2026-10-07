import type { SupabaseClient } from "@supabase/supabase-js";
import { matchKeywords } from "@/lib/retrieval/keywords";
import { DEFAULT_LIMIT, type SearchOptions, localEmbedQuery, search } from "@/lib/retrieval/search";
import type { RetrievedChunk } from "@/lib/retrieval/types";

/**
 * What a draft is written from: hybrid search, plus places kept for the
 * sermon notes and manuals a question names by keyword.
 *
 * Search alone ranks the Finding Salaam manual against the whole library,
 * and a question that says "Mecca" can still come back as Spurgeon on
 * pilgrimage. A note's `keywords` are the owner saying "questions in these
 * words belong here", so when one matches, that note's best passages for
 * the question are guaranteed a place. They are still passages retrieved
 * for this question, by the same search; the keywords only decide that
 * they are looked for.
 */

/** Places kept for each note a question names. */
export const ROUTED_PER_NOTE = 3;
/** Notes a question may be routed to, strongest match first. */
export const MAX_ROUTED_NOTES = 2;

export interface KeywordedNote {
  title: string;
  keywords: string[];
}

export interface RoutedNote {
  title: string;
  /** The keywords that matched, for the terminal and the evals. */
  matched: string[];
}

/** The notes whose keywords occur in the question, most keywords first. */
export function routeNotes(question: string, notes: readonly KeywordedNote[]): RoutedNote[] {
  return notes
    .map((note) => ({ title: note.title, matched: matchKeywords(question, note.keywords) }))
    .filter((route) => route.matched.length > 0)
    .sort((a, b) => b.matched.length - a.matched.length)
    .slice(0, MAX_ROUTED_NOTES);
}

/**
 * The general results with every routed passage in them. Routed passages
 * keep their place if search already ranked them; the rest go at the end,
 * displacing the weakest general results, never each other.
 */
export function mergeRouted(general: RetrievedChunk[], routed: RetrievedChunk[], limit: number): RetrievedChunk[] {
  const routedById = new Map(routed.map((chunk) => [chunk.id, chunk]));
  const others = general.filter((chunk) => !routedById.has(chunk.id));
  const kept = new Set(others.slice(0, Math.max(limit - routed.length, 0)).map((chunk) => chunk.id));
  const inPlace = general
    .filter((chunk) => kept.has(chunk.id) || routedById.has(chunk.id))
    .map((chunk) => routedById.get(chunk.id) ?? chunk);
  const appended = routed.filter((chunk) => !general.some((g) => g.id === chunk.id));
  return [...inPlace, ...appended].slice(0, Math.max(limit, routed.length));
}

export interface RetrieveOptions extends SearchOptions {
  notes: readonly KeywordedNote[];
  /** The notes source's row id; null when it has not been ingested. */
  notesSourceId: string | null;
}

export interface Retrieved {
  chunks: RetrievedChunk[];
  routes: RoutedNote[];
}

export async function retrieve(question: string, options: RetrieveOptions): Promise<Retrieved> {
  const { notes, notesSourceId, ...searchOptions } = options;
  const limit = searchOptions.limit ?? DEFAULT_LIMIT;
  // Both searches embed the same question; do it once.
  const embed = searchOptions.embedQuery ?? localEmbedQuery;
  let vector: Promise<number[]> | null = null;
  const embedQuery = (query: string) => (vector ??= embed(query));

  const general = await search(question, { ...searchOptions, embedQuery });
  const routes = routeNotes(question, notes);
  if (!routes.length || !notesSourceId) return { chunks: general, routes: notesSourceId ? routes : [] };

  const fromNotes = await search(question, {
    ...searchOptions,
    embedQuery,
    sourceIds: [notesSourceId],
    limit: 40,
    maxPerSource: 40,
  });
  const routed = routes.flatMap((route) =>
    fromNotes
      .filter((chunk) => chunk.chapter === route.title)
      .slice(0, ROUTED_PER_NOTE)
      .map((chunk) => ({ ...chunk, keywords: route.matched })),
  );
  return { chunks: mergeRouted(general, routed, limit), routes };
}

/** The notes source's id, or null when nothing from content/notes has been ingested yet. */
export async function sourceIdForSlug(client: SupabaseClient, slug: string): Promise<string | null> {
  const { data, error } = await client.from("sources").select("id").eq("slug", slug).maybeSingle();
  if (error) throw new Error(`looking up source ${slug}: ${error.message}`);
  return (data as { id: string } | null)?.id ?? null;
}
