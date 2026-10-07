/**
 * Matching words someone wrote against a hand-written keyword list.
 *
 * Two things use it: the scripture situation map (content/scripture/
 * themes.json), and the keywords on a sermon note or manual that send a
 * question about Mecca or the Qur'an to the Finding Salaam manual. It is
 * plain string matching with no dependencies, so it also runs in the browser
 * for the ask box, where what someone types never leaves their device.
 *
 * A keyword is lower-case words separated by spaces; a trailing `*` on a word
 * matches any ending ("muslim*" matches "Muslims"). Apostrophes are dropped
 * on both sides, so "qur'an", "qur’an" and "quran" are one word, and a bare
 * "ill" would also match "I'll": use a phrase such as "fell ill" instead.
 */

export const KEYWORD = /^[a-z0-9* ]+$/;
export const KEYWORD_MESSAGE = "keywords are lower-case words, spaces and * only";

/** Lower case, apostrophes dropped, so "can't", "can’t" and "cant" are one word. */
export function normaliseForMatch(text: string): string {
  return text.toLowerCase().replace(/['’‘`]/g, "");
}

function keywordPattern(keyword: string): RegExp {
  const words = keyword
    .trim()
    .split(/\s+/)
    .map((word) =>
      word.endsWith("*") ? `${word.slice(0, -1).replace(/[^a-z0-9]/g, "")}[a-z]*` : word.replace(/[^a-z0-9]/g, ""),
    );
  return new RegExp(`\\b${words.join("\\s+")}\\b`);
}

const patterns = new Map<string, RegExp>();
function compiled(keyword: string): RegExp {
  let pattern = patterns.get(keyword);
  if (!pattern) {
    pattern = keywordPattern(keyword);
    patterns.set(keyword, pattern);
  }
  return pattern;
}

/** The keywords that occur in the text, in the order given. */
export function matchKeywords(text: string, keywords: readonly string[]): string[] {
  const haystack = normaliseForMatch(text);
  return keywords.filter((keyword) => compiled(keyword).test(haystack));
}
