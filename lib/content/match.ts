import { matchKeywords, normaliseForMatch } from "@/lib/retrieval/keywords";
import { isStopword } from "@/lib/retrieval/text";

/**
 * What the ask box on /ask matches a typed question against: the published
 * answers and the sermon notes and manuals, as a small index the page ships
 * with. Matching runs in the browser, so what someone types goes nowhere
 * unless they choose to send it.
 *
 * Two signals. A note's keywords, written by the owner, are the strong one:
 * "Mecca" finds the Finding Salaam manual, and any answer that cites it.
 * Shared words are the other, weighted so that a rare word ("Mecca",
 * "doubt") counts for more than a common one ("God", "pray").
 */

export interface IndexedQuestion {
  slug: string;
  title: string;
  question: string;
  excerpt: string;
  topics: string[];
  /** The keywords of the notes the answer cites. */
  keywords: string[];
}

export interface IndexedNote {
  slug: string;
  title: string;
  /** "Sermon notes" or "Training manual". */
  label: string;
  /** Where it is read: /notes/<slug>, or /learn/<slug> for a manual. */
  href: string;
  summary: string | null;
  keywords: string[];
}

export interface AskIndex {
  questions: IndexedQuestion[];
  notes: IndexedNote[];
}

export interface Match<T> {
  item: T;
  score: number;
  /** Keywords that matched, if any. */
  keywords: string[];
}

export interface Matches {
  questions: Match<IndexedQuestion>[];
  notes: Match<IndexedNote>[];
}

const KEYWORD_WEIGHT = 3;
/** Below this a question is not shown: roughly one keyword, or two good shared words. */
export const MIN_QUESTION_SCORE = 2.5;
export const MIN_NOTE_SCORE = 3;

/** A rough stem, enough that "doubts", "doubting" and "doubted" meet. */
function stem(word: string): string {
  if (word.length > 5 && word.endsWith("ing")) return word.slice(0, -3);
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && word.endsWith("ed")) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

/** Content words, stemmed and de-duplicated. */
export function terms(text: string): string[] {
  const out = new Set<string>();
  for (const word of normaliseForMatch(text).split(/[^\p{L}\p{N}]+/u)) {
    if (word.length < 3 || isStopword(word) || /^\d+$/.test(word)) continue;
    out.add(stem(word));
  }
  return [...out];
}

/** How rare each term is across everything that can be matched: log(1 + N / df). */
function weights(documents: string[][]): Map<string, number> {
  const df = new Map<string, number>();
  for (const doc of documents) for (const term of new Set(doc)) df.set(term, (df.get(term) ?? 0) + 1);
  const n = documents.length;
  return new Map([...df].map(([term, count]) => [term, Math.log(1 + n / count)]));
}

export function findMatches(
  query: string,
  index: AskIndex,
  options: { maxQuestions?: number; maxNotes?: number } = {},
): Matches {
  const asked = terms(query);
  if (!asked.length) return { questions: [], notes: [] };

  const questionText = index.questions.map((q) => ({
    strong: new Set(terms(`${q.title} ${q.question}`)),
    weak: new Set(terms(`${q.excerpt} ${q.topics.join(" ")}`)),
  }));
  const noteText = index.notes.map((n) => ({
    strong: new Set(terms(n.title)),
    weak: new Set(terms(n.summary ?? "")),
  }));
  const idf = weights([...questionText, ...noteText].map((t) => [...t.strong, ...t.weak]));
  const overlap = (text: { strong: Set<string>; weak: Set<string> }) =>
    asked.reduce((sum, term) => {
      const w = idf.get(term) ?? 0;
      return sum + (text.strong.has(term) ? 2 * w : text.weak.has(term) ? w : 0);
    }, 0);

  const questions = index.questions
    .map((item, i) => {
      const keywords = matchKeywords(query, item.keywords);
      return { item, keywords, score: keywords.length * KEYWORD_WEIGHT + overlap(questionText[i]) };
    })
    .filter((m) => m.score >= MIN_QUESTION_SCORE)
    .sort((a, b) => b.score - a.score)
    .slice(0, options.maxQuestions ?? 3);

  const notes = index.notes
    .map((item, i) => {
      const keywords = matchKeywords(query, item.keywords);
      return { item, keywords, score: keywords.length * KEYWORD_WEIGHT + overlap(noteText[i]) };
    })
    .filter((m) => m.score >= MIN_NOTE_SCORE)
    .sort((a, b) => b.score - a.score)
    .slice(0, options.maxNotes ?? 2);

  return { questions, notes };
}
