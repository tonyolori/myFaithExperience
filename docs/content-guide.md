# Guide: notes, answers and questions

How to add sermon notes and training manuals, write answers from them,
answer the questions people send, and put it all live. Every command runs
from the `app/` folder.

## The short version

| I want to… | Command |
| --- | --- |
| Start the local database | `open -a Docker`, then `npm run db:start` |
| Turn a sermon PDF into a note | `npm run notes:import -- path/to/notes.pdf` |
| Turn a manual PDF into a note | `npm run notes:import -- manual.pdf --kind manual --title "Its title"` |
| Put notes into the local library | `npm run ingest -- --source myfaithexperience-notes` |
| Check what a question would draw on | `npm run search -- "Why do Muslims go to Mecca?"` |
| Draft an answer | `npm run authoring -- draft "Did Jesus really die on the cross?"` |
| See drafts nobody has read | `npm run authoring -- review` |
| See questions people sent | `npm run authoring -- inbox` |
| Answer a sent question | `npm run authoring -- draft --request <id>` |
| Set a sent question aside | `npm run authoring -- dismiss <id>` |
| See the church's materials | <http://localhost:3000/learn> with `npm run dev` |
| Put notes into the production library | [Ingesting into production](#7-ingesting-into-the-production-database) |

## 1. Before you start, each session

```bash
cd app
open -a Docker              # wait for the whale icon to settle
npm run db:start            # the local Supabase database
```

Once, and again after any `npm install` (which removes it):

```bash
npm run embed:install       # the local embedding model's runtime, about 300 MB
```

Drafting answers also needs `DEEPSEEK_API_KEY` in `.env.local`. Importing,
ingesting and searching need no model key.

When you're done: `npm run db:stop`. Your data is kept.

## 2. Adding a sermon note

1. **Import the PDF.**

   ```bash
   npm run notes:import -- ~/Downloads/rest-for-the-weary.pdf --title "Rest for the weary"
   ```

   This copies the PDF into `content/notes/files/` (readers download it as it
   is) and writes `content/notes/rest-for-the-weary.md`. It prints the
   headings it found. Add `--dry-run` to see the result without writing
   anything.

   A Word document: save it as PDF first. A scanned PDF (photos of pages) has
   no text to read and is refused. You can also skip the PDF entirely: copy
   `content/notes/_template.md`, rename it, and type the note in.

2. **Read the note it wrote.** Fix anything the layout scrambled. If the
   import printed "Tables on pages …", those parts are jumbled. Rewrite them as
   short headings and paragraphs, as was done for the Finding Salaam manual.

3. **Fill in the top of the file:**

   ```yaml
   preacher: Pastor Ade
   date: 2026-10-05
   scripture:
     - Matthew 11:28-30
   summary: One or two sentences for the card on /notes.
   keywords:
     - rest
     - weary
     - burn* out          # * matches any ending: burnt, burned, burnout
   ```

   **Keywords** decide which questions this note answers. Any question that
   uses one gets this note's best passages, and the ask box shows the note.
   Write them in lower case, as the words people actually use.

   The **body** of the note, below the `---`, is what answers are drawn from.
   The frontmatter is not, so put the key truths in the body. Its `##`
   headings become the places citations point to: "Rest for the weary, Key
   truths".

4. **Put it into the library:**

   ```bash
   npm run ingest -- --source myfaithexperience-notes
   ```

   Only new or changed notes are embedded; the rest are reused. Changing only
   the keywords needs no re-ingest, since they are read from the file.

5. **Check it is found:**

   ```bash
   npm run search -- "I'm exhausted, how do I rest in God?"
   ```

   Look for `Keywords send this to "Rest for the weary"` and passages marked
   `kept by keywords`.

6. **See it on the site:** `npm run dev`, then <http://localhost:3000/notes>.

## 3. Adding a training manual

The same steps, with `--kind manual`:

```bash
npm run notes:import -- ~/Downloads/manual.pdf --kind manual --title "Finding Salaam training manual"
```

A manual is read chapter by chapter on `/learn` rather than as one page on
`/notes`; add `collection: celebration-church` to list it under the church
(see [Your church's materials](#your-churchs-materials-on-learn)).
Long manuals usually have tables, so expect to tidy those by hand. Give a
manual a generous keyword list, because it is competing with the whole
library. The Finding Salaam manual's list is a good model: Islam, Muslims,
Mecca, the Qur'an, Ramadan, plus Nigerian words such as sallah and alhaji, and
phrases like "five times a day".

**Only publish what you have the right to publish.** Every note and manual is
offered as a public download. Check with the author or ministry first. A
guest preacher's notes need their permission.

## Your church's materials on /learn

`/learn` (**Learn** in the menu) is where people find Celebration Church
International's materials. It lists each training manual with what it covers,
how long it takes to read, **Start learning** and **Download**. Each manual
has a contents page (`/learn/<slug>`), listing every chapter and section, and
the questions it answers. Each chapter is its own page, with its sections at
the top and previous/next links at the bottom.

A note or manual appears there when its frontmatter names the collection:

```yaml
kind: manual
collection: celebration-church    # the file content/collections/celebration-church.md
ministry: Finding Salaam          # optional: the ministry within the church
```

- **Manuals** are split into parts at their own "Chapter 1: …" headings, with
  everything before the first one as the introduction. A manual without
  "Chapter" headings is split at every `##` heading. To change where chapters
  fall, change the headings in the note.
- **Sermon notes** with `collection: celebration-church` are listed under the
  church on `/learn` too, and still have their own page on `/notes`.
- **The church's description** on `/learn` comes from
  `content/collections/celebration-church.md`: its `summary`, a `website` link
  if you add one, and anything you write below its `---`.
- **Another church or ministry** gets its own file in `content/collections/`,
  and its own section on `/learn`.

Citations in answers link straight to the right chapter and section, such as
`/learn/finding-salaam-training-manual/chapter-4-the-difference#4-3-difference-…`.

## 4. Writing answers

1. **Draft one:**

   ```bash
   npm run authoring -- draft "Did Jesus really die on the cross?"
   ```

   It prints the passages it found before writing, so you can see what the
   answer will rest on. Then it writes
   `content/questions/did-jesus-really-die-on-the-cross.mdx`, marked
   `reviewed: false`. It takes about a minute.

   Good first questions for the Finding Salaam manual:

   ```bash
   npm run authoring -- draft "Did Jesus really die on the cross?"
   npm run authoring -- draft "Is Allah the same as the God of the Bible?"
   npm run authoring -- draft "My Muslim friend says the Bible has been corrupted. What do I say?"
   npm run authoring -- draft "How do I share my faith with a Muslim neighbour?"
   npm run authoring -- draft "Why do Christians call Jesus the Son of God?"
   ```

   To try a question without writing a file: `npm run authoring -- ask "…"`.

2. **Read it on the site.** With `npm run dev` running, open
   <http://localhost:3000/ask>. Drafts show with an "Unreviewed draft"
   banner. Click each numbered marker and check that the source really says
   what the sentence claims. That is where drafts most often go wrong.

3. **Edit the file** in `content/questions/` as you like. Every `[S1]`-style
   label you keep must still match a source in the file's `citations` list,
   or the build stops and names the problem.

4. **Approve it:** change `reviewed: false` to `reviewed: true`, and delete
   the banner lines starting with `>`.

5. **Check it builds:** `npm run build`. It refuses while any answer is still
   `reviewed: false`. `npm run authoring -- review` lists those.

## 5. Answering questions people send

On `/ask`, people type a question and see matching answers and notes
straight away. If nothing fits, they can tick the consent box and send it.

```bash
npm run authoring -- inbox          # waiting questions; crisis-flagged ones first
npm run authoring -- inbox --all    # including answered and dismissed ones
```

Each has a short id, such as `c28d0cf7`. Then:

```bash
npm run authoring -- draft --request c28d0cf7
npm run authoring -- draft --request c28d0cf7 "Your own wording of the question"
npm run authoring -- dismiss c28d0cf7
```

The question's wording is published with the answer, so use the second form
whenever the sender wrote anything personal. A valid draft marks the request
answered, then continue from step 2 of [Writing answers](#4-writing-answers).

A question marked **CRISIS LANGUAGE** came from someone who used words about
self-harm, abuse or danger. They were shown the support lines when they
typed it. The inbox is anonymous, so there is no way to contact them; read
those questions first and consider writing an answer that speaks to them.

## 6. Putting it live

The `/ask` and `/notes` pages are built from the files in `content/` when the
site is deployed. Publishing is committing and pushing:

```bash
git add content/
git commit -m "Add sermon notes on rest; answer three questions about Islam"
git push origin main
```

On a push to `main`, CI applies new database migrations to production. That
includes the `question_requests` table the ask box sends to, which needs the
`SUPABASE_PROJECT_REF`, `SUPABASE_ACCESS_TOKEN` and database-password secrets
set in GitHub. To apply them by hand instead:

```bash
export SUPABASE_PROJECT_REF=<20-letter ref>
npx supabase link --project-ref "$SUPABASE_PROJECT_REF"
npx supabase db push
```

**Sending questions needs Upstash in production.** Without
`UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` in the hosting
environment, `/api/questions` refuses everything rather than run without a
rate limit. People can still search; they just can't send.

## 7. Ingesting into the production database

**When you need this.** The live site never reads notes from the database:
it reads the files. Production ingest matters only if you want to draft
answers, search or run evals against the production database rather than
your local one, for example from another computer. The Bible must be in
production regardless, because the personal-prayer route reads scripture
from it. See [testing-ai.md](./testing-ai.md#7-online-the-deployed-site).

**What you need**, from the Supabase dashboard → your project → Project
Settings → API:

- the **project URL**, `https://<project-ref>.supabase.co`
- the **service_role** key (secret)

The service-role key bypasses every security rule. Never put it in the
hosting environment, `.env.local` or a commit, and don't type it where your
shell history keeps it. Paste it at a hidden prompt instead:

```bash
cd app
export SUPABASE_URL=https://<project-ref>.supabase.co
export NEXT_PUBLIC_SUPABASE_URL="$SUPABASE_URL"
read -s SUPABASE_SERVICE_ROLE_KEY   # paste the key and press Enter; nothing is shown
export SUPABASE_SERVICE_ROLE_KEY
```

Values set this way win over `.env.local` for this terminal window only.
Setting both URL variables means the command can't fall back to your local
database by mistake.

**The notes and manuals:**

```bash
npm run ingest -- --source myfaithexperience-notes
```

Embeddings are computed on your machine and written to production. The
Finding Salaam manual takes about a minute and a half.

**Everything** (the Bible, every book and the notes):

```bash
npm run ingest -- --all
```

On an empty production database this takes over an hour, mostly the Bible.
It can be stopped and re-run: finished chunks are kept and skipped.

**Check it worked**, still in the same window:

```bash
npm run search -- "Why do Muslims go to Mecca?"
```

You should see `Keywords send this to "Finding Salaam training manual"` and
passages from it. With the same window open, `npm run authoring -- draft` and
`npm run authoring -- inbox` now work against production too. The inbox in
production is where real visitors' questions arrive.

**When you're done**, close the window, or:

```bash
unset SUPABASE_URL NEXT_PUBLIC_SUPABASE_URL SUPABASE_SERVICE_ROLE_KEY
```

so the next command goes back to your local database.

## 8. When something goes wrong

| What you see | What it means |
| --- | --- |
| `The local embedder is not installed` | Run `npm run embed:install` (an `npm install` removed it) |
| `fetch failed` or connection refused on ingest or search | The local database isn't running: `open -a Docker`, then `npm run db:start` |
| `Only N words of text came out of …` | The PDF is a scan. It needs OCR, or type the note in by hand |
| `share the title "…"` | Two notes have the same title. Each needs its own |
| `cites the sermon note "…", which is not in content/notes` | A note an answer cites was renamed or removed. Re-check that answer |
| `the answer cites S9, which no source in the file resolves` | A label was edited or a citation removed. Fix the label or restore the citation |
| `This build would publish N file(s) nobody has read` | An answer still says `reviewed: false` |
| No `Keywords send this…` line for a question | None of the note's keywords appear in it. Add the words people use |
| Sending a question on the live site says it isn't available | Upstash isn't configured in production, or the migration hasn't been applied |
