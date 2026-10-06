/**
 * Scripture references: recognising them in free text and normalising the
 * book name so a reference resolves to a passage by lookup instead of search.
 *
 * This is why the live prayer path needs no embeddings. "Philippians 4:6-7"
 * is an address, not a topic: parsing it and fetching those verses is exact,
 * instant and impossible to hallucinate. Everything the parser cannot resolve
 * falls through to full-text search.
 */

export interface ScriptureRef {
  /** Canonical book name, as stored in `chunks.book`. */
  book: string;
  chapter: number;
  /** null when the reference names a whole chapter ("Psalm 23"). */
  verseStart: number | null;
  /** null when the reference names a single verse. */
  verseEnd: number | null;
}

/**
 * The 66-book Protestant canon with the abbreviations people actually type.
 * First name in each row is canonical; ingest stores that spelling, so the
 * parser and the corpus always agree.
 */
const BOOKS: string[][] = [
  ["Genesis", "Gen", "Ge", "Gn"],
  ["Exodus", "Exod", "Ex", "Exo"],
  ["Leviticus", "Lev", "Le", "Lv"],
  ["Numbers", "Num", "Nu", "Nm"],
  ["Deuteronomy", "Deut", "Dt", "De"],
  ["Joshua", "Josh", "Jos", "Jsh"],
  ["Judges", "Judg", "Jdg", "Jg"],
  ["Ruth", "Rth", "Ru"],
  ["1 Samuel", "1 Sam", "1Sam", "1 Sa", "1Sa", "I Samuel", "First Samuel"],
  ["2 Samuel", "2 Sam", "2Sam", "2 Sa", "2Sa", "II Samuel", "Second Samuel"],
  ["1 Kings", "1 Kgs", "1Kgs", "1 Ki", "1Ki", "I Kings", "First Kings"],
  ["2 Kings", "2 Kgs", "2Kgs", "2 Ki", "2Ki", "II Kings", "Second Kings"],
  ["1 Chronicles", "1 Chron", "1Chron", "1 Chr", "1Chr", "I Chronicles"],
  ["2 Chronicles", "2 Chron", "2Chron", "2 Chr", "2Chr", "II Chronicles"],
  ["Ezra", "Ezr"],
  ["Nehemiah", "Neh", "Ne"],
  ["Esther", "Esth", "Est"],
  ["Job", "Jb"],
  ["Psalms", "Psalm", "Pss", "Ps", "Psa", "Psm"],
  ["Proverbs", "Prov", "Pr", "Prv"],
  ["Ecclesiastes", "Eccles", "Eccl", "Ec", "Qoh"],
  ["Song of Solomon", "Song of Songs", "Song", "SOS", "Canticles", "Cant"],
  ["Isaiah", "Isa", "Is"],
  ["Jeremiah", "Jer", "Je"],
  ["Lamentations", "Lam", "La"],
  ["Ezekiel", "Ezek", "Eze", "Ezk"],
  ["Daniel", "Dan", "Da", "Dn"],
  ["Hosea", "Hos", "Ho"],
  ["Joel", "Jl"],
  ["Amos", "Am"],
  ["Obadiah", "Obad", "Ob"],
  ["Jonah", "Jon", "Jnh"],
  ["Micah", "Mic", "Mi"],
  ["Nahum", "Nah", "Na"],
  ["Habakkuk", "Hab", "Hb"],
  ["Zephaniah", "Zeph", "Zep", "Zp"],
  ["Haggai", "Hag", "Hg"],
  ["Zechariah", "Zech", "Zec", "Zc"],
  ["Malachi", "Mal", "Ml"],
  ["Matthew", "Matt", "Mt"],
  ["Mark", "Mk", "Mrk"],
  ["Luke", "Lk", "Luk"],
  ["John", "Jn", "Jhn"],
  ["Acts", "Ac"],
  ["Romans", "Rom", "Ro", "Rm"],
  ["1 Corinthians", "1 Cor", "1Cor", "1 Co", "1Co", "I Corinthians"],
  ["2 Corinthians", "2 Cor", "2Cor", "2 Co", "2Co", "II Corinthians"],
  ["Galatians", "Gal", "Ga"],
  ["Ephesians", "Eph", "Ephes"],
  ["Philippians", "Phil", "Php", "Pp"],
  ["Colossians", "Col", "Co"],
  ["1 Thessalonians", "1 Thess", "1Thess", "1 Th", "1Th", "I Thessalonians"],
  ["2 Thessalonians", "2 Thess", "2Thess", "2 Th", "2Th", "II Thessalonians"],
  ["1 Timothy", "1 Tim", "1Tim", "1 Ti", "1Ti", "I Timothy"],
  ["2 Timothy", "2 Tim", "2Tim", "2 Ti", "2Ti", "II Timothy"],
  ["Titus", "Tit", "Ti"],
  ["Philemon", "Philem", "Phlm", "Pm"],
  ["Hebrews", "Heb", "Hbr"],
  ["James", "Jas", "Jm"],
  ["1 Peter", "1 Pet", "1Pet", "1 Pe", "1Pe", "I Peter"],
  ["2 Peter", "2 Pet", "2Pet", "2 Pe", "2Pe", "II Peter"],
  ["1 John", "1 Jn", "1Jn", "1 Jo", "1Jo", "I John"],
  ["2 John", "2 Jn", "2Jn", "2 Jo", "2Jo", "II John"],
  ["3 John", "3 Jn", "3Jn", "3 Jo", "3Jo", "III John"],
  ["Jude", "Jud", "Jd"],
  ["Revelation", "Rev", "Re", "Apocalypse"],
];

export const CANONICAL_BOOKS: readonly string[] = BOOKS.map(([canonical]) => canonical);

/**
 * Three-letter book codes, as Bible files use them: USFM's (JHN, MRK, PHP)
 * and the variants ebible.org's verse-per-line files use (JOH, MAR, PHI).
 *
 * These are for reading files only, deliberately kept out of the free-text
 * parser below: "Mar 5" in somebody's message is far more likely to be the
 * fifth of March than the fifth chapter of Mark.
 */
const BOOK_CODES: Record<string, string> = Object.fromEntries(
  (
    [
      ["Genesis", "GEN"], ["Exodus", "EXO"], ["Leviticus", "LEV"], ["Numbers", "NUM"],
      ["Deuteronomy", "DEU"], ["Joshua", "JOS"], ["Judges", "JDG"], ["Ruth", "RUT"],
      ["1 Samuel", "1SA"], ["2 Samuel", "2SA"], ["1 Kings", "1KI"], ["2 Kings", "2KI"],
      ["1 Chronicles", "1CH"], ["2 Chronicles", "2CH"], ["Ezra", "EZR"], ["Nehemiah", "NEH"],
      ["Esther", "EST"], ["Job", "JOB"], ["Psalms", "PSA"], ["Proverbs", "PRO"],
      ["Ecclesiastes", "ECC"], ["Song of Solomon", "SNG", "SOL"], ["Isaiah", "ISA"],
      ["Jeremiah", "JER"], ["Lamentations", "LAM"], ["Ezekiel", "EZK", "EZE"], ["Daniel", "DAN"],
      ["Hosea", "HOS"], ["Joel", "JOL", "JOE"], ["Amos", "AMO"], ["Obadiah", "OBA"],
      ["Jonah", "JON"], ["Micah", "MIC"], ["Nahum", "NAM", "NAH"], ["Habakkuk", "HAB"],
      ["Zephaniah", "ZEP"], ["Haggai", "HAG"], ["Zechariah", "ZEC"], ["Malachi", "MAL"],
      ["Matthew", "MAT"], ["Mark", "MRK", "MAR"], ["Luke", "LUK"], ["John", "JHN", "JOH"],
      ["Acts", "ACT"], ["Romans", "ROM"], ["1 Corinthians", "1CO"], ["2 Corinthians", "2CO"],
      ["Galatians", "GAL"], ["Ephesians", "EPH"], ["Philippians", "PHP", "PHI"],
      ["Colossians", "COL"], ["1 Thessalonians", "1TH"], ["2 Thessalonians", "2TH"],
      ["1 Timothy", "1TI"], ["2 Timothy", "2TI"], ["Titus", "TIT"], ["Philemon", "PHM"],
      ["Hebrews", "HEB"], ["James", "JAS", "JAM"], ["1 Peter", "1PE"], ["2 Peter", "2PE"],
      ["1 John", "1JN", "1JO"], ["2 John", "2JN", "2JO"], ["3 John", "3JN", "3JO"],
      ["Jude", "JUD"], ["Revelation", "REV"],
    ] as string[][]
  ).flatMap(([canonical, ...codes]) => codes.map((code) => [code, canonical])),
);

/** The canonical book for a file's book code, or null (including the deuterocanon). */
export function bookFromCode(code: string): string | null {
  return BOOK_CODES[code.trim().toUpperCase()] ?? null;
}

/** Alias (lower case, punctuation and spacing stripped) → canonical name. */
const BY_ALIAS = new Map<string, string>();
for (const [canonical, ...aliases] of BOOKS) {
  for (const name of [canonical, ...aliases]) BY_ALIAS.set(key(name), canonical);
}
// "Psalm 23" and "Psalms 23" are the same book; so are the numeral spellings.
BY_ALIAS.set("song", "Song of Solomon");

function key(name: string): string {
  return name
    .toLowerCase()
    .replace(/^(?:i{1,3})\s+/, (m) => `${m.trim().length} `)
    .replace(/^first\s+/, "1 ")
    .replace(/^second\s+/, "2 ")
    .replace(/^third\s+/, "3 ")
    .replace(/[.\s]+/g, "");
}

/** The canonical spelling of a book name, or null if it is not a book. */
export function normaliseBook(name: string): string | null {
  return BY_ALIAS.get(key(name)) ?? null;
}

/**
 * Alternation over every spelling above, longest first so "1 Corinthians"
 * wins over "1 Co". Literal spaces become `\s*` because people type "1Cor"
 * as often as "1 Cor".
 */
const ALTERNATION = [...new Set(BOOKS.flatMap((row) => row))]
  .sort((a, b) => b.length - a.length)
  .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s*"))
  .join("|");

/**
 * Abbreviations that are also ordinary words ("is", "am", "no", "so", "ti").
 * A lower-case one in the middle of a sentence is prose, not a citation:
 * "the rent is 400 a month" must not become Isaiah 400. Anything this short
 * has to be capitalised to count as a reference.
 */
const SHORT_ALIAS_MAX = 3;

/**
 * "Philippians 4:6-7", "Phil 4:6–7", "Ps 23", "1 Cor 13:4-7". Chapter-only
 * references keep verseStart null, which the SQL reads as "the whole chapter".
 */
const REFERENCE = new RegExp(
  String.raw`\b(${ALTERNATION})\.?\s*(\d{1,3})(?:\s*[:.]\s*(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?)?\b`,
  "gi",
);

/**
 * Every reference in a piece of text, in order, de-duplicated, capped.
 *
 * The cap matters on the live path: this runs on whatever somebody typed, and
 * the result becomes a database query parameter. A person cannot make that
 * query unbounded by pasting a chapter list.
 */
export function parseReferences(text: string, max = 5): ScriptureRef[] {
  const out: ScriptureRef[] = [];
  const seen = new Set<string>();
  for (const match of text.matchAll(REFERENCE)) {
    const typed = match[1];
    if (typed.length <= SHORT_ALIAS_MAX && typed[0] === typed[0].toLowerCase()) continue;
    const book = normaliseBook(typed);
    if (!book) continue;
    const chapter = Number(match[2]);
    if (!Number.isInteger(chapter) || chapter < 1 || chapter > 150) continue;
    const verseStart = match[3] ? Number(match[3]) : null;
    const verseEnd = match[4] ? Number(match[4]) : verseStart;
    if (verseEnd !== null && verseStart !== null && verseEnd < verseStart) continue;
    const ref: ScriptureRef = { book, chapter, verseStart, verseEnd };
    const id = formatRef(ref);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(ref);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * "Philippians 4:6-7". The spelling used in `chunks.ref` and in citations.
 *
 * One special case: the book is "Psalms" but a citation of one psalm reads
 * "Psalm 34:18", which is how the prayers in content/ already cite it.
 */
export function formatRef(ref: ScriptureRef): string {
  const book = ref.book === "Psalms" && ref.verseStart !== null ? "Psalm" : ref.book;
  if (ref.verseStart === null) return `${book} ${ref.chapter}`;
  if (ref.verseEnd === null || ref.verseEnd === ref.verseStart) {
    return `${book} ${ref.chapter}:${ref.verseStart}`;
  }
  return `${book} ${ref.chapter}:${ref.verseStart}-${ref.verseEnd}`;
}

export function formatVerseRange(
  book: string,
  chapter: number,
  verseStart: number,
  verseEnd: number,
): string {
  return formatRef({ book, chapter, verseStart, verseEnd });
}
