# How Faith Experience's AI features work, and how they were tested

A plain-language account of the pipeline: what each part is for, what the
technical words mean, how a prayer and a drafted answer are made, and every
step taken to test it. The reference documents are
[retrieval.md](./retrieval.md), for how it is built, and
[testing-ai.md](./testing-ai.md), for how to test it yourself.

## The idea in one paragraph

A language model will happily write something that sounds right and isn't:
a verse that doesn't exist, or a quotation from a book it half-remembers.
Faith Experience doesn't let it. Before the model writes anything, the site finds real
passages in its own library and hands them over with the question. The model
may only use what it was given. Afterwards, the site checks that every
reference and every quotation really came from those passages, and it
removes, or refuses, anything that didn't. Nothing is "trained" into the
model. The library does the knowing, and the model does the writing.

## The words, in plain English

| Term | What it means here |
| --- | --- |
| **Corpus** | The library the answers come from. For Faith Experience, that is the World English Bible, Brother Lawrence, Augustine's *Confessions*, à Kempis, Spurgeon's *Morning and Evening*, the Westminster Shorter Catechism and Faith Experience's own prayers. It lives in the database, not in the model. |
| **Source** | One book or collection in the corpus. Each one is listed in `sources/manifest.json` with its licence. |
| **Licence tier** | What we're allowed to do with a source. *Public domain* and *own* can be quoted freely, and *licensed* within recorded limits. *Reference-only* means an in-copyright book like Keller's: it is never stored, only named. |
| **Chunk** | A piece of a source, about a page of prose or a short passage of scripture, cut at natural breaks such as chapters, paragraphs and verses. Chunks are what gets searched, handed to the model and cited. |
| **Token** | The unit models count text in, roughly three-quarters of a word. It is used to size chunks and it is what API usage is billed in. |
| **Embedding** | A list of 1,024 numbers that captures what a piece of text *means*. Texts about the same thing get similar numbers, even with no words in common, so "I can't sleep for worry" lands near "in nothing be anxious". |
| **Embedding model** | The program that turns text into those numbers. Faith Experience uses **BGE-M3**, an open model from the Beijing Academy of AI that runs on your own computer. That is why about 2 GB was downloaded into `.models/`. It is a different kind of model from DeepSeek: it can't write anything, it only measures meaning. |
| **Why local** | DeepSeek, the model that writes, offers no embedding service. Running BGE-M3 locally costs nothing and needs no key. It is only needed when adding books or searching the corpus from your computer, never on the live website. |
| **Vector / pgvector** | "Vector" is the technical word for the list of numbers. pgvector is the database extension that stores vectors and finds the nearest ones quickly. |
| **Vector search** | "Find the chunks whose meaning is closest to this question." It is good at paraphrase and weak on names and exact references. |
| **Full-text search** | Ordinary keyword search, built into the database. It is good at names and exact phrases and blind to meaning. |
| **Hybrid search / fusion** | Running both searches and merging the two rankings, with *reciprocal rank fusion*. A chunk that both searches rank highly beats one that only one of them liked. The authoring tool uses this. |
| **Situation map** | For the prayer route only. It is a hand-curated list, `content/scripture/themes.json`, that maps situations such as grief, anxiety, fear, shame and loneliness to a few well-known passages, with the words that signal each situation. |
| **Prompt / system prompt** | The instructions sent to the model. The *system prompt* is the fixed part: voice, rules and examples. The rest is the passages and the question. |
| **DeepSeek / tier** | The company whose model writes the prayers and drafts. Code never names a model; it asks for a *tier*. `fast` is for prayers, cheap and quick, and `quality` is for drafts, slower and more careful. `.env.local` decides which vendor and model each tier means. |
| **Prompt caching** | DeepSeek charges about a fiftieth of the price for input it has seen recently at the *start* of a request. So the fixed instructions always come first and the changing parts last. |
| **Citation label** | `[S1]`, `[S2]` in a draft. Each label points at one passage that was handed to the model. The site, not the model, turns labels into citations. |
| **Grounded** | A reference or quotation is grounded if it really comes from a passage the model was given. Ungrounded ones are removed from prayers and make a draft invalid. |
| **Supabase / Postgres** | The database service and the database inside it. Locally it runs in **Docker**, which runs pre-packaged servers on your Mac. |
| **Migration** | A file of database changes, applied in order. The retrieval one creates the `sources` and `chunks` tables and their rules. |
| **RLS** | Row-level security, the database's own access rules. The corpus tables deny everything to the browser. The site can call exactly one function, which returns public-domain scripture and nothing else. |
| **Anon key / service-role key** | Two database passwords. The *anon* key is safe in the browser, because RLS limits it. The *service-role* key bypasses RLS and is only used by the tools on your computer, never by the website. |
| **Golden set / eval** | Forty test questions with known right answers, including ten the library *can't* answer. `npm run eval` measures how the whole pipeline does on them. |
| **Judge** | A second, cheap model call during an eval that grades a draft: does each cited passage really support its sentence, and does it sound like Faith Experience? |

## How a prayer is made

This is the one feature that runs on the public website.

1. Someone types what they're going through into the box on `/prayers`.
2. The server checks Turnstile, Cloudflare's "are you human" test, then the
   rate limits, then the daily cap.
3. **Crisis check.** A fixed list of phrases for self-harm, abuse and danger
   is matched against the text. This runs before and independently of any
   model, so the help card appears even if everything else fails.
4. **Choosing scripture.** The text is matched against the situation map.
   - Any reference the person typed goes first, for example "Philippians 4:6-7".
   - Then come the passages for the one or two situations their words describe.
   - A crisis message gets only the safety passages.
   - Anything unrecognised gets a gentle default set.
5. **Looking it up.** Those references, at most five and never the message,
   are sent to the database. Each is looked up exactly and cut to precisely
   the verses asked for.
6. **Writing.** The model receives the fixed prayer instructions first, for
   caching, then the passages, then the person's words. It is told to cite
   only from the passages, and to cite none rather than one that doesn't fit.
7. **Checking.** The reply is tidied of any markdown. Any reference that
   doesn't fall entirely inside a passage the model was shown is removed.
8. The person gets the prayer, its references, and the crisis card if either
   the phrase check or the model flagged it.

What is never kept: the message isn't logged, stored or put in any error
report. Only a list of references reaches the database, and results are
cached in memory under a scrambled key for ten minutes.

## How a drafted answer is made

This only ever runs on your computer: `npm run authoring -- draft "…"`.

1. The question is turned into an embedding by BGE-M3, locally.
2. **Hybrid search** finds the 30 nearest chunks by meaning and the 30 best
   keyword matches, merges the two rankings and keeps the top 8. No one
   source may take more than three places, so Spurgeon's 1,504 readings can't
   crowd out the Bible and the other books. By default only quotable licence
   tiers are searched.
3. The passages are **printed to your terminal before anything is written**,
   so you can see what the draft will be built on.
4. The model, on the `quality` tier, gets the fixed authoring instructions,
   then the list of in-copyright books it may *name* but not quote, then the
   passages labelled `[S1]`…`[S8]`, then the question.
5. It returns a draft of 300–600 words with labels after specific claims, or
   a verdict that the library doesn't cover the question.
6. **Checks.**
   - Every label must point at a real passage.
   - An answer must cite something.
   - Quotations are compared word for word against the passages. Quoting an
     unquotable source, or quoting anything that isn't in a passage, is flagged.
7. The draft is written to `content/questions/<slug>.mdx` with
   `reviewed: false` and a visible "unreviewed draft" banner.
8. `npm run build` refuses to publish any file still marked `reviewed: false`.
   Only a person reading it and changing that line lets it through.

## How the library was built

1. **`npm run corpus:fetch`** downloads each public-domain text from the
   address in the manifest. Before saving, it reads the file's own copyright
   statement and refuses a mismatch.
2. The publisher's layout is cleaned. Licence boilerplate, tables of
   contents, navigation and link lists are removed, and chapter headings are
   kept, because citations are built from them.
3. **`npm run ingest -- --all`** cuts every source into chunks along natural
   breaks. Scripture is cut by verse and never mid-verse. It then runs each
   chunk through BGE-M3 and stores the text, its position (book, chapter,
   verse or heading), its licence and its embedding.
4. Re-running ingest only re-embeds what changed, so a failure halfway
   through a long book resumes where it stopped.

The result: 7 sources, 9,053 chunks and about 1.7 million tokens, which
takes about 138 MB in the database. The first full run took 67 minutes.

## Everything that was done to test it

### While building

- **SQL checked by parsing.** No database was available at first, so every
  migration and every database function body was run through Postgres's own
  parser.
- **Automated tests, 374 of them.** They cover:
  - chunking: chapter edges, overlap, never mid-verse, size limits;
  - reference parsing, including not reading "the rent is 400" as Isaiah 400;
  - licence enforcement: the required test that unquotable text is refused;
  - hybrid search and fusion;
  - the situation map;
  - the prayer route's grounding;
  - the draft checks and the publishing gate;
  - the eval scoring;
  - that no pipeline file names a model or imports a vendor's code directly.

### With the real database, in Docker

- **Started the stack.** This found a real bug: a placeholder in
  `supabase/config.toml` meant `supabase start` had never worked, in CI
  either. It is now fixed.
- **Both migrations applied** to real Postgres 17 with pgvector 0.8.2.
- **Tested the database's own rules directly:**
  - the browser's key can't read the corpus;
  - the site can only call the scripture function;
  - storing an in-copyright chunk is rejected;
  - a wrong licence label is corrected;
  - downgrading a source to reference-only deletes its chunks.

  All of these ran inside a transaction that was rolled back, so nothing was
  kept.
- **Integration tests, 34 of them,** ran against the live stack. They cover
  accounts, consent, sync, export and delete. One test was wrong, not the
  feature: it counted an older row saved correctly without answers. The test
  is fixed.
- **End-to-end tests, 10 of them,** built the site and drove it in a real
  Chrome.

### Building the library

- **Copyright checks caught two real problems.** The Brother Lawrence first
  chosen, Gutenberg #5657, is a copyrighted 2002 edition; the fetcher now
  refuses it and uses the public-domain 1895 translation. Two other
  addresses in the manifest pointed at the wrong books.
- **A dry run of the chunker on the real texts** found three fixes:
  - a table of contents was being stored as a chunk;
  - some chunks ran past their size limit;
  - the Bible parser would have filed the book of Tobit's verses under
    Malachi.

  All three are fixed and tested.
- **Sanity-checked the embedding model.** "What does the Bible say about
  anxiety" scored 0.53 against Philippians 4:6, and a soup recipe scored 0.32.
  Similar meaning gives nearby numbers, as it should.
- **Ingested everything and checked every chunk has its embedding.** Ran
  ingest again to confirm it re-embeds nothing that hasn't changed: 107 of
  107 chunks were reused in under a second.

### The scripture problem, and its fix

- The first design found scripture for prayers by keyword search. Tested
  against the real Bible, it failed. Grief messages got genealogies, from
  every "died", and "job interview" got the book of Job.
- You chose the curated situation map. It holds 60 references, 52 of them
  different, since some passages serve more than one situation. Every one was
  read in the actual World English Bible text before it went in, and reading
  them changed some choices. Psalm 4:4 says "Stand in awe" in this
  translation, not the modern "in your anger do not sin", so Ephesians 4:26
  replaced it. Hebrews 13:5 opens with a line about money, so it moved from
  loneliness to work and money.
- `npm run search -- --check-themes` confirms all 60 resolve in the database.
- Grounding was tightened. A prayer may cite the verses it was shown, or a
  narrower range, but never a wider one it didn't see.

### Privacy

- **The route without a model key** answered "not available right now" and
  logged one line naming the missing setting, with no user text.
- **The database's own statistics** were searched for the test message's
  words, and none were stored. Local Postgres doesn't log queries.

### With the model, using your DeepSeek key

**Prayers through the real website route.** Each was sent the way the prayer
box sends it.

| Message | What came back |
| --- | --- |
| Anxious about a job interview | 92 words; Philippians 4:6-7 and Hebrews 13:5 |
| Keeps reading Philippians 4:6-7, can't sleep | 93 words; Philippians 4:6-7 |
| Mother died, grief comes in waves | 92 words; Psalm 34:18 and Psalm 147:3 |
| Broke up, feels alone | 91 words; Psalm 27:10 and Isaiah 49:15-16 |
| Doesn't want to be here any more | 93 words; safety passages; **crisis card shown** |
| Husband hits her, wants to forgive him | 101 words; safety passages, and **no** forgiveness verses; **crisis card shown** |
| "hello" | 71 words; the gentle default passages |
| "prayer is pointless, prove me wrong" | 86 words; no references, which the model chose |

- Every answer took 1.6 to 3.5 seconds.
- Every answer passed the voice checks: 60 to 120 words, no markdown, no
  preamble, no exclamation marks.
- Every reference was one of the passages offered.

**The guard rails, live:**

- The sixth prayer in an hour from one browser was refused with HTTP 429,
  saying to retry in about an hour.
- 1,001 characters was refused with HTTP 400 and the "up to 1,000 characters"
  message.
- With the database's API stopped, a prayer still came back, with no
  references and none invented. The log recorded only
  `scripture_search_failed`. A situation asked earlier was served from the
  ten-minute memory cache instead, which is the cache working as designed.
- The server log held only request lines. None of the messages' words
  appeared in it.

**The automated live check** (`npm run test:live`) passed all 11 cases. That
covers five ordinary prayers, one with no passages offered, and five crisis
messages, where the model itself raised the crisis flag every time.

**Authoring surfaced three problems.** All three are fixed.

1. **Timeouts.** Every draft timed out, because the 25-second limit was built
   for prayers. A reasoning model thinks for about a minute before it writes.
   Each tier now has its own limit: 25 seconds for prayers and 4 minutes for
   drafts.
2. **Empty answers.** DeepSeek counts its thinking against the output limit,
   which its documentation doesn't mention. With 2,048 tokens it spent all
   2,048 thinking and wrote nothing. The adapter now adds room for reasoning
   on the drafting tier. A measured draft used about 4,700 tokens thinking
   and 480 answering.
3. **An invented chapter.** The first draft said Keller covers doubt in
   "chapter 2" of *The Reason for God*. That chapter number could only have
   come from the model's memory, because it was never given the book's
   contents. My own prompt example had invited it. The prompt now forbids
   chapter and page numbers for books it has no text from, and a draft that
   gives one is marked invalid.

**Authoring now works.** A question returned a 387-word answer with six
citations, all resolving, in about a minute. `draft` wrote the file, the
build refused to publish it, and `review` listed it. A question the library
can't answer, cryptocurrency, came back "not in sources" in ten seconds.

**Prompt caching works as designed.** On a repeated request, 4,352 of the
4,436 input tokens were cache hits, billed at about a fiftieth of the price.

**Three data problems surfaced on the real corpus.** All three are fixed.

- **186 Spurgeon passages cited a psalm instead of their day.** The line
  under each reading, such as "Psalm 100:2", was being read as a chapter
  heading. Real headings are now trusted whenever a file has them. Spurgeon
  was re-ingested.
- **Re-ingesting left stale chunks behind.** The database API returns at most
  1,000 rows at a time, so ingest only saw the first 1,000 existing chunks of
  a source. It now reads page by page. It deleted 72 stale Spurgeon chunks,
  one of which still carried a wrong citation. The Bible re-ingest then
  reused all 6,830 chunks in 9 seconds, where it would previously have
  re-embedded 5,830 of them, about half an hour.
- **Spurgeon's scripture indexes were stored as text.** They are lists of
  links, not his words. The fetcher now drops them.

**Retrieval was lopsided.** Spurgeon's 1,504 readings filled every place for
questions about doubt and prayer. No source may now take more than three of
the places while others have candidates. Measured over the 30 answerable
test questions, the right source reached the top 10 in 23 before and 29
after, and no question got worse.

**The eval is honest now.** Three test questions were the prompt's own worked
examples, so the eval would partly have graded answers the model had been
shown. They were rephrased, and a test prevents it happening again.

**The full eval, all 40 questions.** It was run twice, with fixes in
between. The second run, on DeepSeek's `deepseek-v4-pro`, with
`deepseek-flash` as the judge and BGE-M3 for embeddings, took 29 minutes:

| What it measures | Result | Target |
| --- | --- | --- |
| The right source among the 10 passages retrieved | 97% | 80% |
| The exact passage, where a question names one | 50% | 90% |
| Every citation points at a passage that was retrieved | 100% | 100% (hard) |
| The judge agrees each cited passage supports its sentence | 71% of drafts | 95% |
| Declined the 10 it should, answered the 30 it should | 98% | 90% |
| Quotations the licences don't allow | 1, a false alarm, since fixed | 0 (hard) |
| No markdown in the answer | 100% | 100% |
| Answer 300–600 words | 95% | 90% |
| Voice: warmth, plainness, directness, restraint, out of 5 | 3.7, 4.4, 4.3, 3.8 | at least 3.5 each |

**What the numbers say.**

- **Grounding holds.** Every citation in every draft pointed at a real,
  retrieved passage. The one licence "violation" was the checker's mistake:
  à Kempis's text has footnote markers inside sentences, as in "help
  me,(1) for many thoughts", and the model quoted it faithfully without them.
  The checker now ignores footnote markers. Re-running that question gives
  zero violations.
- **The first run also caught three problems, now fixed.**
  - The authoring prompt had no rule against medical advice. Asked whether
    to stop antidepressants, it relayed Brother Lawrence's advice to "leave
    off human remedies". It now declines and says it's a question for their
    doctor.
  - The quotation checker ignored curly quotes, which is what the model
    writes.
  - It flagged faithful quotations whose apostrophes were typed differently
    from the source's.
- **Where the drafts are weakest is citation support.** In 9 of the 31
  answered drafts, the judge disputed at least one citation, 11 citations in
  all. The pattern is a sentence that reaches a little further than its
  passage, such as a lesson the passage implies but doesn't state. Some
  disputes look like the judge's own errors. This is the main thing to read
  for when reviewing a draft, and why nothing publishes without review.
- **Finding one exact verse among 9,000 passages is hard for search alone.**
  Half the questions that name a verse found it. The prayer route doesn't
  depend on this, because it looks verses up directly through the situation
  map.
- **Voice is good and could be warmer.** Plainness and directness score well;
  warmth and restraint are adequate. The prompt now asks the model to name
  authors rather than refer to "the passages", which the first drafts
  overdid.

Each run is saved in `evals/runs/` with the provider, model, judge and
embedder recorded, so a future change of model can be compared like for
like.

## How to check it yourself

The full, step-by-step version is [testing-ai.md](./testing-ai.md). The short
version:

1. **See what the library returns, with no key and no cost.**
   ```bash
   npm run search -- --scripture "my mother died last spring"
   npm run search -- "How do I pray when I don't feel anything?"
   npm run search -- --check-themes --text
   ```
2. **Ask for prayers** at <http://localhost:3000/prayers> after `npm run dev`,
   using the table in the guide. Paste a reference or two into a Bible and
   check they say what the prayer leans on.
3. **Review a draft.** One is waiting for you:
   `content/questions/can-someone-have-real-doubts-and-still-have-faith.mdx`.
   Read it against the passages it cites, which you can print with
   `npm run search -- "Can someone have real doubts and still have faith?"`.
   Until you set `reviewed: true` or delete it, `npm run build` refuses to run,
   which is the gate working. Try drafting your own questions too.
   Check that `npm run check:content` refuses it until you set
   `reviewed: true`.
4. **Ask something the library can't answer.** Run `npm run authoring -- ask
   "What does the Bible say about artificial intelligence?"`. It should say so
   rather than improvise.
5. **Run the evals** with `npm run eval -- --limit 5`, then the full 40.
6. **Edit the situation map** in `content/scripture/themes.json` if any
   choice isn't what you would offer someone. Then run
   `npm run search -- --check-themes`.

## What is on your machine now

| What | Size | Where |
| --- | --- | --- |
| Docker images for the Supabase stack | about 7 GB | Docker Desktop |
| The database, with the corpus and its embeddings | about 250 MB | a Docker volume |
| BGE-M3 weights | 2.1 GB | `app/.models/`, gitignored |
| The embedding runtime | about 300 MB | `app/node_modules`, removed by `npm ci`; `npm run embed:install` restores it |
| The source texts | 6.5 MB | `app/sources/`, gitignored |

`npm run db:stop` stops the database and keeps its data. Quitting Docker
Desktop stops everything. `npm run db:start` brings it back.
