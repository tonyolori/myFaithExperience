# Retrieval and authoring

Faith Experience answers questions from its own library, not from a model's memory of
the world. This document covers the pipeline that makes that true: how texts
get in, how they are chunked, how they are searched, how a draft is written
and checked, and what has to happen when the embedding model changes.

There are two consumers.

1. **The authoring tool**, run locally. It drafts an answer to a question from
   retrieved passages, with citations, and writes it to
   `content/questions/<slug>.mdx` marked `reviewed: false`. A person edits and
   approves it before it is published. This is the main thing.
2. **The live scripture path** in `POST /api/prayer`. Before writing a prayer
   the route looks up 3–5 real passages and tells the model to cite only
   those.

## The rule everything else serves

Every claim and every citation must trace to a chunk that was actually
retrieved and put in the prompt. Nothing is fine-tuned. Nothing is "trained
on" our books. If the retrieved passages do not answer the question, the
correct output says so.

Four layers hold that up, and they are deliberately redundant:

| Layer | What it stops |
| --- | --- |
| The prompt (`content/voice/authoring-prompt.md`) | The model drawing on its own knowledge, and quoting books it was only given a title for |
| `lib/authoring/draft.ts` | A citation label that resolves to no retrieved passage, and an answer that cites nothing |
| `lib/retrieval/licence.ts` | A quotation from a tier that may not be quoted, a licensed source quoted past its limit, and any quoted span that appears in no retrieved chunk |
| The database (`supabase/migrations/20260917120000_retrieval.sql`) | An in-copyright text being stored at all |

Citations in a draft are built from the metadata on the chunks that were in
the prompt. The model supplies prose and labels; it never supplies a citation.

## Licence tiers

Every source carries one, recorded in `sources/manifest.json` and mirrored
into the `sources` table.

| Tier | What it means |
| --- | --- |
| `public-domain` | Index and quote freely. The WEB Bible, Brother Lawrence, Augustine, Spurgeon, à Kempis, the historic catechisms. |
| `licensed` | Index and quote within the terms recorded in the manifest. `quoteMaxWords` is the total that may be quoted from that source in one answer. **With no limit recorded, nothing may be quoted** — "within the terms" cannot be satisfied by terms nobody wrote down. |
| `own` | Our prayers, questions and reading plans. Quote freely. |
| `reference-only` | In-copyright books: Keller, Comer, Ortlund, Fee & Stuart, Miller, Foster. **Never ingested.** They exist as a title, an author and a year, so that an answer can say "Keller works through this in chapter 3 of *The Reason for God*" and stop there. |

Two consequences worth knowing:

- A `reference-only` chunk cannot be represented in the database. The licence
  is denormalised onto every chunk by a trigger, and a check constraint
  rejects that value. A bug in the ingest script cannot put Keller in the
  corpus.
- If a source's licence changes to `reference-only` — a licence lapses, or a
  public-domain claim turns out to be wrong — its chunks are deleted by a
  trigger, not left retrievable.

### Translations have their own copyright

The commonest way to get this wrong is to reason from the age of the work.
Augustine died in 430 and the *Confessions* is public domain; Henry Chadwick's
1991 translation of it is not. The same is true of à Kempis, and of "updated
language" editions of Spurgeon. The `notes` field on each manifest entry
records which edition is the free one. Use that edition.

The King James Version is a live question rather than a settled one: it is
public domain in the United States and held under perpetual Crown letters
patent in the United Kingdom, which is where this site is read. The corpus
uses the World English Bible, which its publisher dedicated to the public
domain outright.

## Building the corpus

The texts are not in git. `npm run corpus:fetch` rebuilds `sources/` from the
download each manifest entry records, and every adapter checks the file's own
rights statement against the licence the manifest claims before writing
anything:

| Adapter | Source | What it checks | What it does to the layout |
| --- | --- | --- | --- |
| `gutenberg` | Project Gutenberg plain text | Refuses a file Gutenberg marks **COPYRIGHTED** when the manifest says public-domain | Keeps only the text between the START and END markers; capitalised headings become `#`/`##`/`###`; title pages and tables of contents are dropped |
| `ccel` | CCEL's text export | Requires CCEL's own "Rights: Public Domain" | Drops metadata, navigation, link numbers, editorial notes and the URL list; column-zero lines become headings; each catechism question becomes its own heading |
| `ebible-vpl` | ebible.org verse-per-line zip | Requires the translation's about file to say it is in the public domain | Keeps the 66 books and reports what it dropped (the WEB also ships the deuterocanon) |

The checks exist because the obvious download is sometimes the wrong one.
Project Gutenberg's #5657 *The Practice of the Presence of God* is a
copyrighted 2002 edition, and nothing in the title says so. The public-domain
1895 Revell translation is #13871. CCEL's `westminster3` is the Westminster
Confession, not the Shorter Catechism, which is `westminster1`.

## Adding a source

1. **Decide the licence tier first.** If it is in copyright, it is
   `reference-only` and no file of it belongs anywhere near `sources/`.
2. Add an entry to `sources/manifest.json`. `path` is relative to `sources/`;
   `format` is `verses` for a Bible and `prose` for everything else;
   `isScripture` marks a translation the prayer route may read, and requires
   `public-domain`.
3. Put the text where the entry says, or give the entry a `fetch` block and
   run `npm run corpus:fetch -- --source <slug>`. Plain text, Markdown, MDX
   and EPUB are read; anything else in the folder is ignored.
4. `npm run ingest -- --dry-run sources/<path>` to see how it chunks before
   spending anything on it.
5. `npm run ingest -- sources/<path>`.

`npm run ingest -- --list` shows what the manifest holds. Ingest refuses a
path that no manifest entry claims, which is the point: a book cannot get
into the corpus by being dropped in a folder, only by someone writing down
what it is and what may be done with it.

## Chunking

A chunk is the unit that gets retrieved, quoted and cited, so its edges have
to fall where a reader would put them. A chunk that begins mid-argument and
ends mid-sentence makes a citation that looks precise and is not.

**Prose** (`chunkProse`) targets ~600 tokens with ~15% overlap:

- A chapter change always starts a new chunk, and overlap is never carried
  across one: the end of chapter three attributed to chapter four is worse
  than no overlap.
- Inside a chapter, whole paragraphs accumulate to the target. Overlap is
  whole paragraphs from the end of the previous chunk; if even one paragraph
  is bigger than the overlap budget, its closing sentences are carried
  instead, so overlap can never inflate the next chunk.
- A paragraph longer than a whole chunk is split at sentence ends, and a
  single "sentence" longer than a chunk (a list, or a very long period) at
  word boundaries. Those are the only places a chunk boundary is not one the
  author wrote. Overlap never exceeds its budget, so no chunk exceeds its
  target by more than the overlap.
- A prose chunk's citation is the heading path it opens under: "First
  Conversation", "Book I, Chapter III", "Morning, January 1".
- Headings are read from Markdown (`#`, `##`, `###`), from setext underlines,
  and from the plain-text forms old books use ("Letter 4", "Chapter II"). EPUB
  headings become Markdown ones on the way in, so a book's own structure
  survives into `chunks.chapter` and therefore into its citations.

**Scripture** (`chunkScripture`) is chunked by passage at ~180 tokens:

- A verse is never split, and a chunk never spans a chapter.
- There is no overlap. A verse in two chunks means the same citation twice.
- Book, chapter and verse range are stored as columns, so "Philippians 4:6-7"
  resolves by index lookup rather than by search.
- 180 tokens rather than 600 because scripture retrieves better as passages
  than as pages. Override per source with `targetTokens`.

Token counts are estimates (`estimateTokens`): the larger of characters ÷ 4
and words × 1.3. They size chunks and warn when a chunk would overflow the
embedder's window. Nothing bills by them. Replacing them with a real
tokenizer is one function; the chunker tests assert shape, not exact counts.

### What actually gets embedded

The chunk text under a heading line naming the source and the position — "The
Practice of the Presence of God — Letter 4" — because a psalm does not contain
the word "Psalms" and a letter does not contain "Letter 4". The stored `text`
stays clean, since quotations are checked against it. `chunks.text_sha` covers
the whole embedded string, so editing a book's title in the manifest
re-embeds it.

## Embeddings

DeepSeek has no embeddings endpoint. There is no equivalent of
`/v1/embeddings` in its API; this was checked against
<https://api-docs.deepseek.com> on 2026-09-17 and is still true. So vectors
are computed locally, which for a batch job over a fixed corpus is faster than
it sounds, costs nothing and needs no key.

`lib/retrieval/embed.ts` has the same shape as `lib/ai`: one `embed()`, one
local implementation, a registry that a hosted one could join.

| `EMBED_MODEL` | Dimensions | Pooling | Prefixes | Window |
| --- | --- | --- | --- | --- |
| `BAAI/bge-m3` (default) | 1024 | CLS | none | 8192 tokens |
| `intfloat/multilingual-e5-large` | 1024 | mean | `query: ` / `passage: ` | 512 tokens |

Both are 1024-dimensional, which is what `chunks.embedding` is declared as.
The prefixes matter: E5 was trained with them and scores poorly without, and
its 512-token window is shorter than the default prose chunk, so a 600-token
chunk would be silently truncated. Ingest warns when that would happen.

### The runtime is installed on demand

`@huggingface/transformers` is about 300 MB with its ONNX runtime, and it is
needed a few times a year. It is deliberately not in `package.json`:

```
npm run embed:install     # installs the pinned version, without saving it
```

Weights land in `.models/` (override with `EMBED_CACHE_DIR`), which is
gitignored and survives `npm ci`. The first ingest downloads them.

### Changing the embedding model

Vectors from two models are not comparable, so a mixed corpus silently ranks
badly rather than failing. The model that produced each source's vectors is
recorded in `sources.embed_model` and on every chunk, which is how a mismatch
is detectable at all.

To change it:

1. If the new model's width is not 1024, write a migration that alters
   `chunks.embedding` and the check on `sources.embed_dim`. Both change
   together, on purpose.
2. Add it to `EMBED_MODELS` in `lib/retrieval/embed.ts`.
3. Set `EMBED_MODEL` and run `npm run ingest -- --all --reembed`.
4. Run `npm run eval` and compare the numbers with the last run in
   `evals/runs/`. Recall is the one to watch.

Without `--reembed`, ingest re-embeds anything whose recorded model differs
anyway; the flag forces the rest.

## Retrieval

`lib/retrieval/search.ts` runs both retrievers over the same chunks and fuses
their rankings.

- Vector similarity (cosine, HNSW index), top 30.
- Postgres full-text (`websearch_to_tsquery`, GIN index), top 30.
- Fused with reciprocal rank fusion, `1/(60 + rank)`, returning the top 6–10.
- No source takes more than three places while other sources have candidates.
  Spurgeon's *Morning and Evening* is 1,504 chunks of devotional prose about
  faith, doubt and prayer, and uncapped it filled every place for many
  questions. Measured over the golden set's 30 answerable questions, the
  right source reached the top 10 for 23 uncapped and 29 capped, and no
  question got worse. If the other sources run out of candidates, the capped
  source fills the remaining places.
- Optional filters on licence and source. The default licence filter is the
  three quotable tiers, so nothing unquotable can reach a prompt.

Both halves are needed. Pure vector search is weak exactly where this corpus
is strongest — proper nouns, book names, chapter references, the particular
phrasing of a psalm — and pure keyword search misses a question asked in
different words from the answer. Fusion is by rank rather than by score
because cosine similarity and `ts_rank_cd` have different scales and a
weighted sum of them is a number with no meaning.

Full-text queries are built from `searchTerms()`: lower-cased, stopwords
dropped, de-duplicated, capped, and joined with `or`. Joining with spaces
would mean AND, and a sentence's worth of words ANDed together matches
nothing.

### Keyword routing to notes and manuals

A note in `content/notes/` can carry `keywords`. When a question uses one,
`retrieve()` in `lib/authoring/retrieve.ts` runs the same hybrid search a
second time, restricted to the notes source, and keeps up to three of that
note's passages (`ROUTED_PER_NOTE`, for at most two notes). They keep their
place if the general search already ranked them; otherwise they displace the
weakest general results. The authoring tool, `npm run search` and the evals
all retrieve through it, and mark routed passages "kept by keywords".

This exists because one long manual is ranked against the whole library. A
question about Mecca has nothing to compete with and finds the Finding Salaam
manual anyway. A question about a neighbour who "prays five times a day"
names no Islamic word, and search alone returned Spurgeon and Augustine. The
keywords are the owner saying which words belong to which teaching. They
never add a passage that search didn't retrieve for the question; they only
decide that it is looked for.

### Scripture, and why it uses neither embeddings nor search

`searchScripture()` is a separate path for the live prayer route. It never
searches. It decides which passages to offer, then looks each one up exactly
by book, chapter and verse:

1. **References the person typed** come first. "Philippians 4:6-7" is an
   address, not a topic.
2. **Situations.** `content/scripture/themes.json` maps eleven common
   situations, including grief, anxiety, fear, shame, loneliness, illness,
   exhaustion, doubt, work and money, anger and being hurt, and decisions, to
   three to five well-known passages each. Each situation has a list of
   trigger words. The one or two situations a message most clearly describes
   contribute their passages in turn.
3. **Crisis.** When the route's crisis detection fires, or despair words
   appear, only the safety passages are offered, instead of every situation.
   A verse about forgiving each other is the wrong thing to hand someone who
   is being hurt at home.
4. **Anything else** gets a gentle default set.

At most five references are looked up. Each passage is cut to exactly the
verses asked for: a request for Psalm 34:18 offers verse 18, not the five
verses its chunk happens to hold, and Philippians 4:6-7 is put back together
across the chunk boundary between its two verses.

This replaced full-text search, which was tried first and measured against
the ingested Bible. It matched words rather than situations. "Grief comes in
waves" brought back genealogies (every "died") and Exodus's wave offering, and
"a job interview" brought back the book of Job. Vector search would have
fixed that, but it needs an embedding per request, and DeepSeek has no
embeddings endpoint. The map is predictable, costs nothing per request, and
is content that can be read and edited.

Editing the map: change `content/scripture/themes.json`, then

```
npm run search -- --check-themes          # every reference resolves in the corpus
npm run search -- --check-themes --text   # ...and prints each passage, to proofread
npm test                                  # the map is validated; a malformed reference fails
```

Triggers are lower-case words or phrases, and a trailing `*` matches any
ending. Apostrophes are dropped before matching, so a bare trigger like `ill`
would also match "I'll": use a phrase such as `fell ill` instead.

## Looking at retrieval on its own

```
npm run search -- "Is it okay to doubt God?"             # what a draft would be written from
npm run search -- --scripture "I can't sleep for worry"   # what the prayer route would offer
```

No model call and no key. For a question, it shows each passage's source,
licence and where it ranked in the vector and full-text lists. For
scripture, it shows the references typed, the situations recognised and
exactly what was looked up. A draft or a prayer cannot be better than its
passages, so this is the first place to look.

## Authoring

```
npm run authoring -- draft "Is it okay to doubt God?"
npm run authoring -- ask   "Is it okay to doubt God?"    # writes nothing
npm run authoring -- review                              # what is unread
```

`draft` retrieves, prints the passages it retrieved **before** generating so
you can see what it is working from, drafts with `tier: 'quality'`, checks the
result and writes `content/questions/<slug>.mdx`.

The written file carries frontmatter (`title`, `question`, `topics`,
`sources`, `citations`, `provider`, `model`, `draftedAt`, `reviewed: false`), a visible
"unreviewed draft" banner, the answer with its `[S1]` labels intact, a Sources
block resolving each label, and a further-reading list. Labels are left in the
prose on purpose: they are what makes the draft checkable. Turn them into
whatever the published page wants during review.

`citations` records each cited passage's source, position and licence, and,
for scripture only, its verses; the `/ask/<slug>` page is built from it. A
citation of a sermon note (`content/notes/`, source `myfaithexperience-notes`)
links to that note and its download. The Sources block lists citations, not
passage text. A draft is one line away
from being published, and a block of quoted passages would be published with
it. The passages themselves stay in the terminal.

If a citation resolves to nothing, or the answer cites nothing at all, or a
licence check fails, the file is still written — with the problem on the page
— and the command exits non-zero.

### The publishing gate

```
npm run build          # runs check:content, then next build
npm run check:content  # on its own
```

Every `.mdx` under `content/questions/` must carry `reviewed: true`, and any
other content file that carries the key must too. `npm run authoring` writes
`reviewed: false`, so a draft cannot be published by being forgotten about,
only by someone opening it, reading it and changing the line. The check is
plain Node with no TypeScript runner so it works wherever the site is built,
and it runs as its own CI step so a failure reads as "unreviewed content"
rather than "build failed".

## The live prayer path

`POST /api/prayer` calls `searchScripture()` on the person's text, passes the
passages into the prompt, and tells the model to cite only those.
`parsePrayer()` then drops any reference that does not fall entirely inside a
passage the model was shown, so the guarantee does not depend on the model
having listened. Citing verse 7 of an offered 4:6-7 is kept; 4:6-9, the whole
chapter or a neighbouring verse is not.

Retrieval is an improvement to the prayer, not a precondition for one. If the
corpus is unreachable the route still answers, with no references rather than
invented ones, and logs the event and the error's name.

### What the route sends, and what it keeps

The route's promise is that what somebody types is never logged or persisted,
and retrieval does not weaken it:

- What leaves the process is a list of at most five scripture references —
  never the message, and no words from it. The list does reveal the
  situation, since grief passages imply grief, but nothing more.
- Results are cached in memory for ten minutes under a **hash** of that
  list. Nothing is written to disk or to Redis, so nothing outlives the
  process, and the values are public-domain scripture that is the same for
  everyone.
- The lookup uses the anon key and one `SECURITY DEFINER` function,
  `search_scripture()`, which can return nothing but public-domain scripture.
  The web app still has no service-role key.

One thing to configure rather than assume: a database can log the statements
it runs, and Supabase's Postgres is set to log bind parameters in full
whenever it logs a statement (`log_parameter_max_length = -1`). The
references reveal a person's situation, so `log_statement` should stay at
`ddl` or `none` and `log_min_duration_statement` at `-1` on any project the
site reads scripture from. Those are the defaults, and with them nothing is
logged. `pg_stat_statements` keeps the query shape with `$1` placeholders,
not the values; that was checked against the local stack.

## Evals

```
npm run eval                      # the whole golden set
npm run eval -- --case doubt-and-faith # one case
npm run eval -- --no-judge        # skip the second model call
npm run eval -- --strict          # soft thresholds fail too
```

`evals/golden-set.json` holds 40 questions: 30 the corpus should answer, each
naming the source a right answer has to reach, and 10 it cannot, which should
be declined. Some name an exact passage.

Reported: retrieval recall (top 10), passage recall, citation validity,
citation support, refusal accuracy, licence violations, format cleanliness,
length, and four voice scores from `evals/rubric.md`.

Format and length are checked in code. What is left for the judge is whether
a cited passage really supports the sentence it is attached to, and whether
the prose sounds like Faith Experience.

Citation validity and licence violations are hard thresholds in
`evals/thresholds.json`: below them the command exits non-zero. The rest warn.
Every run is written to `evals/runs/` with the provider, the concrete model
that answered, the judge model and the embedder, which is also how you would
validate a switch back to Anthropic: run it, switch `AI_PROVIDER`, run it
again, compare the two files.

A case whose sources are not ingested yet is skipped rather than failed. An
empty corpus reports "nothing to measure", not 0%.

CI runs the golden set when the prompt, the retrieval code, the corpus
manifest or the golden set changes, and skips itself when the model key or the
corpus project is not configured.

## Cost, and why prompt order is not arbitrary

DeepSeek's context cache is automatic and prefix-based: a request hits it only
by matching a prefix of an earlier one, and cache-hit input is roughly a
fiftieth of the price of a miss (`deepseek-flash`, off-peak: $0.003 against
$0.15 per million tokens; `deepseek-v4-pro`: $0.022 against $0.66). So every
prompt here is built the same way:

- **System prompt**: the voice guide, the rules, the worked examples. Byte for
  byte identical on every request. Nothing per-request may go in it.
- **User message**: the books that may be pointed at, then the retrieved
  passages, then the question last.

This is why the authoring prompt is its own file rather than the prayer
prompt: `content/voice/system-prompt.md` asks for a 60–120 word prayer as a
JSON object, and reusing it would put that instruction in front of every
draft. The two share a voice by hand, and both are cache prefixes.

DeepSeek also charges off-peak rates (half of peak) outside 01:00–04:00 and
06:00–10:00 UTC on weekdays, which is worth knowing before re-running the
whole golden set.

## The database objects

In `supabase/migrations/20260917120000_retrieval.sql`:

| Object | What it is |
| --- | --- |
| `sources` | One row per manifest entry, including the in-copyright titles |
| `chunks` | The retrievable unit: text, metadata, `vector(1024)`, a generated `tsvector` that indexes the reference and headings with the text, and the denormalised licence |
| `match_chunks_by_embedding`, `match_chunks_by_text` | The two halves of hybrid search. Granted to nobody; the CLIs reach them with the service role |
| `search_scripture` | The one function the website may call. `SECURITY DEFINER`, granted to `anon`, public-domain scripture only |

Both tables have RLS enabled with **no policies**, and the grants PostgREST
hands new tables are revoked. This is not user data, and no browser credential
can read it.

## Environment

| Variable | Used by | Notes |
| --- | --- | --- |
| `EMBED_MODEL` | ingest, authoring, eval | Default `BAAI/bge-m3`. Changing it means re-embedding |
| `EMBED_CACHE_DIR` | ingest | Where weights live. Default `.models/` |
| `SUPABASE_SERVICE_ROLE_KEY` | the three CLIs | The corpus is unreadable without it. Never in the web app |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | the site | The prayer route's scripture lookup uses these |
| `AI_PROVIDER` and its key | everything that drafts | See [ai-providers.md](./ai-providers.md) |

## Known gaps

- **The corpus is not in git.** `npm run corpus:fetch` rebuilds it from the
  downloads in the manifest; until it has been run and ingested against a
  database, every eval case is skipped and the prayer route finds no
  scripture, both of which are reported rather than hidden.
- **Answers are authored, not live.** A reader's question is matched in
  their browser against what is already published; one that nothing answers
  can be sent to the inbox and answered with the authoring tool. Generating
  an answer on request would need an embedding per request (DeepSeek has
  none), and would publish text nobody has read.
- **The situation map reads words, not meaning.** "I'm not afraid any more"
  still matches fear, and a situation nobody wrote triggers for gets the
  default passages. Both fail safe, because the model may cite nothing that
  doesn't fit, but the map improves as triggers are added for what people
  actually write.
- **Further reading can name a book but not a place in it.** The brief's
  example pointer was "chapter 3 of *The Reason for God*", but nothing gives
  the model a table of contents, so any chapter it names comes from memory.
  The first live draft did exactly that. The prompt now forbids chapter,
  section and page numbers, and a draft that gives one is invalid and fails
  the eval's citation threshold. Chapter-level pointers need the contents of
  each in-copyright book recorded in the manifest first.
- **Paraphrase is not detectable.** The licence checks catch quotation, word
  for word. An answer that reproduces an in-copyright argument in its own
  words would pass them. The prompt forbids it and the eval's citation-support
  question is the closest thing to a check; a reader is still the real one.
