# Faith Experience

A Christian spiritual growth website: a 25-question spiritual assessment,
written prayers grounded in Scripture, a personal prayer written for your
situation, and a quiet dashboard of your journey.

**Answers come from a library, not from a model's memory.** Written answers
are drafted from public-domain and licensed texts that were actually
retrieved and cited, reviewed by a person, and published as static MDX. The
personal prayer route looks up real scripture before it writes. See
[docs/retrieval.md](docs/retrieval.md).

**Browser-first, account-optional.** Everything works with no account and no
network. All personal data — assessment answers, results, bookmarks, saved
books, reading progress, activity days — lives in the browser under an
anonymous guest id. Signing in is an upgrade, never a gate: it adds the same
data on your other devices, and that is all it adds.

## Running it

```bash
npm install
cp .env.example .env.local   # optional: everything works guest-only with no env at all
npm run dev                  # http://localhost:3000
npm run build && npm start   # production build
```

### With accounts and sync (local Supabase stack)

Needs Docker. The Supabase CLI is a dev dependency, so `npx supabase` works.

```bash
npm run db:start             # starts Postgres, Auth, PostgREST; applies supabase/migrations and seed.sql
npm run db:env               # prints API_URL / ANON_KEY / SERVICE_ROLE_KEY for .env.local
npm run db:reset             # drop and re-apply migrations + seed
npm run db:stop
```

Put `API_URL` and `ANON_KEY` from `db:env` into `.env.local` as
`NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`, restart
`npm run dev`, and `/sign-in` comes alive. Locally, sign-in emails are not
sent — they're captured at **http://localhost:54324** (open it, click the
link). Google sign-in needs an OAuth client; see `.env.example`.

`supabase/seed.sql` creates `dev@myfaithexperience.local` with a saved book, a bookmark
and three activity days, so signing in as that address on a fresh browser
shows `pullAll()` bringing an account's data down.

### Personal prayers (`POST /api/prayer`)

Needs `AI_PROVIDER` and that provider's key (`DEEPSEEK_API_KEY` by default;
`ANTHROPIC_API_KEY` for `AI_PROVIDER=anthropic`), see
[`docs/ai-providers.md`](docs/ai-providers.md). For local development the `.env.example` Turnstile
keys are Cloudflare's published always-pass test pair, and an in-memory rate
limiter is used when Upstash isn't configured. **In production Upstash is
required**: without it the route refuses every request rather than run
uncapped.

Tests:

```bash
npm test                     # unit + component (Vitest, fake IndexedDB, in-memory server)
npm run test:integration     # RLS, consent, LWW, export, delete — against a running local stack
npm run test:e2e             # Playwright; builds and serves on :3100
npm run test:live            # voice + crisis path against the real model provider(s); needs a key
npm run typecheck && npm run lint
```

For `test:integration`, export the local stack's credentials first:
`eval "$(npm run -s db:env)"` — it reads `API_URL`, `ANON_KEY` and
`SERVICE_ROLE_KEY`, and skips itself when they're absent.

`/design` shows every component in every state (dev only; 404s in
production unless `SHOW_DESIGN_PAGE` is set).

## The token system

The palette is defined once, as Tailwind v4 theme tokens in
[`app/globals.css`](app/globals.css). Components never use raw hex values.

| Token | Utility | Value | Use |
|---|---|---|---|
| sand / sage / lavender / amber | `bg-sand` … | `#F5F0EB` `#EEF4F0` `#F5F0F8` `#FDF6EE` | card fills — **backgrounds only** |
| \*-ink | `text-sand-ink` … | `#8C6E52` `#4A7A5A` `#7A5A9A` `#A0722A` | text paired with a fill |
| \*-sel | `bg-sage-sel` … | selected-pill fills | selected topic pills |
| linen | `bg-linen` | `#F8F5F2` | section tint |
| walnut / warmgray | `text-walnut` / `text-warmgray` | `#3D3530` / `#7A6E68` | primary / secondary text |
| parchment | `border-parchment` | `#EAE4DF` | all borders |
| primary | `bg-primary`, hover `bg-primary-hover` | `#A0722A` / `#8C6E52` | the one button colour |

House rules, enforced by the components: 12px radius on everything
(`rounded-xl`), 0.5px borders via the `hairline` / `hairline-t` /
`hairline-b` utilities, no shadows, no gradients, no stock photos, sentence
case everywhere, `text-wrap: pretty` on headings, page padding
`px-page` (= `clamp(20px, 5vw, 72px)`). Headings and scripture use Gelasio
(metric-compatible with Georgia); all UI uses Karla. Never put fill-coloured
text on a fill background.

Accent helpers live in [`lib/ui/accents.ts`](lib/ui/accents.ts) — the card
cycle (sage → lavender → sand → amber) and the score → accent mapping used
by the level pills and bars.

## The storage layer

All persistence is Dexie.js over IndexedDB — never localStorage. Every write
is optimistic (UI first, then persist), wrapped in try/catch so the app
renders sensibly when storage is unavailable.

```
lib/store/db.ts               Dexie schema (v2) + `outbox` markers for sync
lib/store/guest.ts            anonymous guest UUID (IndexedDB, not a cookie); removed once merged into an account
lib/store/assessment.ts       start, answer, goto, complete, latest, inProgress
lib/store/bookmarks.ts        toggle(slug), list()
lib/store/books.ts            save, toggleDone, remove, setProgress
lib/store/activity.ts         markToday(), thisWeek()
lib/store/generatedPrayers.ts save, remove, list — personal prayers the user chose to keep
lib/store/derived.ts          deriveResults(), resultFromRow()
lib/store/local.ts            wipeLocal(), hasLocalData()
lib/store/sync.ts             flushOutbox(), pullAll(), mergeGuestIntoAccount()  ← the whole browser⇄server contract
lib/store/sync/codec.ts       row ⇄ server-row mapping, one spec per table
lib/store/sync/remote.ts      the narrow server interface (supabase-js implementation; tests use an in-memory one)
lib/store/sync/scheduler.ts   flush on write / online / visible / interval, with backoff
```

Every mutation also appends a marker to the `outbox` table. Every synced row
carries `updatedAt`; completed assessments also carry their derived results
(`scores`, `levels`, `overall`, `focusAreas`, `tags`, `doubtFrequency`) so
they can sync — and render on another device — without their raw answers.

`markToday()` fires on any meaningful action (answering a question, opening
a prayer, marking a chapter) and drives the week dots on My Journey. They
are activity days, not a streak.

Zustand holds in-memory UI state only: the assessment flow
(`lib/state/assessmentFlow.ts`), toasts (`lib/state/toast.ts`) and the auth
session (`lib/auth/session.ts`).

## Accounts and sync

Supabase (Postgres + Auth + Row-Level Security). Faith Experience is for people in
Nigeria, but Supabase has no African region, so the project runs in the EU
(Ireland). That is a cross-border transfer under the Nigeria Data Protection
Act; see [Privacy in Nigeria](#privacy-in-nigeria). Auth is **magic link** and **Google** — no passwords. Transactional
mail goes through Resend as Supabase's custom SMTP so it comes from the
Faith Experience domain.

- The schema lives in [`supabase/migrations/`](supabase/migrations/) and is
  applied by the Supabase CLI — locally by `db:start`, in CI by
  `supabase db push`. It is never click-edited in the dashboard. Auth
  settings live in [`supabase/config.toml`](supabase/config.toml) and are
  pushed with `supabase config push`.
- One Postgres table per Dexie table plus `profiles` and `generated_prayers`.
  **RLS is enabled and forced on every table**, deny by default, with
  `user_id = auth.uid()` policies for select, insert, update and delete. That
  is the entire authorisation layer; the anon key is safe in the browser only
  because of it. The service-role key is used by nothing in the app — only by
  the integration tests, to create throwaway users.
- Conflicts: **last write wins by `updated_at`**, enforced both in a Postgres
  trigger and on pull.
- Sign-in lands on `/auth/callback`. Magic links use Supabase's `token_hash`
  flow so a link requested on a laptop works when opened on a phone.

How the outbox, the first-sign-in merge and the conflict rule work is written
up in [`docs/sync.md`](docs/sync.md).

### Privacy: assessment answers are sensitive personal data

The assessment records religious beliefs, which are sensitive personal data
under section 30 of the Nigeria Data Protection Act 2023 (NDPA). By default the raw
per-question `answers` **never leave the browser** — only the derived scores,
levels, focus areas, tags and doubt frequency sync. On `/account` an
unticked-by-default checkbox ("Save my individual answers so I can see how
I've changed") sets `profiles.consent_faith_answers_at`; only then do
answers upload. Unticking it nulls every stored `answers` column server-side
in the same transaction. A database trigger enforces the rule independently
of the client.

`/account` also offers **export** (every server row as one JSON download) and
**delete** (server-side cascade delete, local IndexedDB wipe, sign-out).

## Personal prayers

The "Want a prayer written for your situation?" box on `/prayers` posts to
`POST /api/prayer`, which asks the configured model provider for a prayer
through `complete()` in [`lib/ai/`](lib/ai/) (DeepSeek by default, Anthropic
as a one-variable switch; see [`docs/ai-providers.md`](docs/ai-providers.md))
with the Faith Experience voice system prompt in
[`content/voice/system-prompt.md`](content/voice/system-prompt.md), and
returns `{ prayer, references[], showCrisisResources }`. The model answers
with a small JSON object that [`lib/prayer/generate.ts`](lib/prayer/generate.ts)
parses and tidies (any markdown the model reaches for is stripped).

- **The scripture it cites is real.** Before generating, the route picks up
  to five passages and tells the model to cite only those. It takes any
  reference the person typed, then the passages
  [`content/scripture/themes.json`](content/scripture/themes.json) lists for
  the situation their words describe, such as grief, anxiety, fear, shame or
  loneliness. Crisis messages get only the safety passages. Each passage is
  looked up exactly in the stored Bible, and anything the model cites outside
  them is dropped before the response is built. Only references reach the
  database, never the message. The lookup uses the anon key through one
  `SECURITY DEFINER` function that can read nothing but public-domain
  scripture. If the corpus is unreachable the prayer is still written, with
  no references rather than invented ones. See
  [docs/retrieval.md](docs/retrieval.md).

- **What you write is not kept.** The request body is validated, sent to the
  model, and dropped. It is never written to the database, never logged, and
  never part of an error report — the route logs step names and error class
  names only ([`lib/server/safeLog.ts`](lib/server/safeLog.ts)), and a test
  asserts the input appears in no log line even when the model call throws.
  A prayer is stored only if the user taps **Save this prayer**, and then it
  is the prayer text and references alone. The one other way it is kept is
  feedback with "Include what I wrote and the prayer" switched on (see
  [Feedback](#feedback)).
- **Crisis language** (self-harm, suicidal ideation, abuse, immediate danger)
  is detected deterministically in [`lib/prayer/crisis.ts`](lib/prayer/crisis.ts)
  and by the model. Either sets `showCrisisResources: true`; the client then
  renders a card with Nigerian and international lines. Someone in distress
  always gets a prayer — if the model fails, a fallback prayer is returned
  rather than an error.
- **Abuse and cost control**: a Cloudflare Turnstile token is required;
  Upstash Redis rate-limits to 5 per hour (`PRAYER_HOURLY_LIMIT`) per guest id
  (or user id when signed in) and per IP; a hard daily cap across all users
  (`PRAYER_DAILY_CAP`, default 500) returns 503 once hit and fires one alert
  (error log + optional `ALERT_WEBHOOK_URL`). Guests may use the feature —
  there is no sign-in wall. Input is capped at 1,000 characters.

**Expected cost per call** on `deepseek-flash` (peak rates: $0.30 / 1M
uncached input tokens, $0.006 / 1M cached, $1.20 / 1M output): about 600
uncached input tokens (the person's text and the retrieved passages), about
1,400 cached tokens (the system prompt, which is byte-stable so DeepSeek's
automatic context cache hits) and about 200 output tokens, so **≈ $0.0005 per
prayer**. At the
default daily cap that bounds spend at about **$0.25/day, ~$8/month**. On
the Anthropic fallback (Haiku 4.5) it is about $0.002 per prayer, ~$30/month
at the cap. Set a spend alert in whichever vendor console is live; the cap
here is the hard stop, the console alert is the early warning.

## Privacy in Nigeria

Faith Experience is for people in Nigeria, so the Nigeria Data Protection Act 2023
(NDPA) and the NDPC's General Application and Implementation Directive
(GAID, 2025) apply. Religious beliefs and health are both *sensitive personal
data* (section 30). This is an engineering summary, not legal advice; have it
checked before launch.

- **Personal prayers go abroad.** The text someone types usually reveals
  their faith and often their health. On DeepSeek it is processed in China;
  on Anthropic, in the US. Both are cross-border transfers under sections
  41–43, which need either an adequate level of protection at the recipient
  or the person's informed consent to the transfer. The prayer box needs a
  plain notice saying where the text goes, and that it is not kept, before
  it is sent. Nothing is stored, which helps, but transmitting it is still
  processing.
- **The database is in the EU (Ireland)**, because Supabase has no African
  region. That is also a cross-border transfer, to a jurisdiction with
  protection comparable to the NDPA. Name it in the privacy notice.
- **Derived assessment results sync by default** for signed-in users (scores,
  levels, focus areas, tags, doubt frequency). They describe someone's faith
  too, so they are sensitive data as well. Only the raw answers sit behind the
  consent checkbox today. Consider explicit consent at sign-in for the
  derived results, or a stated lawful basis for them.
- **What already fits:** explicit, unticked-by-default consent for raw
  answers, enforced by the database; export and delete on `/account`; no
  message text in logs; crisis messages handled without storing them.
- **Questions sent from `/ask`** are kept only with explicit, unticked-by-default
  consent that names where they are stored (the EU), which the database also
  enforces. They are anonymous and never logged, but the text itself can
  reveal faith and circumstances. No retention period is set yet.
- **Feedback** is anonymous (no user id, guest id, email or IP), write-only
  from the site, and holds what someone wrote to the model only if they
  switched sharing on for that note. That switch is the explicit consent the
  NDPA asks for. The database refuses content without it. Decide how long
  to keep feedback and say so in the privacy notice; nothing deletes it yet.
- **Registration.** Organisations processing enough Nigerians' data must
  register with the NDPC as a data controller of major importance and file
  compliance audits. Check the current thresholds in the GAID before launch.

## Feedback

People can send feedback in two places:

- **About the site**: `/feedback`, linked from the footer. A category
  (something isn't working, an idea, wording or content, something else) and
  a message.
- **About something the AI wrote**: under every generated prayer,
  [`components/feedback/AiFeedback.tsx`](components/feedback/AiFeedback.tsx)
  asks "Was this prayer helpful?". *Helpful* sends a rating alone. *Not quite
  right* opens a short form: specific issues to tick, an optional note, and a
  switch, **off by default**, to include what they wrote and the prayer. With
  it off, only the ticks and the note are sent. With it on, the request, the
  prayer and its references go too, and the form shows exactly what will be
  sent. The component takes `kind="answer"` and a `contentRef` (the question
  slug) for drafted answers once they are on the site, with its own list of
  issues in [`lib/feedback/options.ts`](lib/feedback/options.ts).

Both post to `POST /api/feedback`
([`lib/feedback/handler.ts`](lib/feedback/handler.ts)): validated, limited to
10 notes per IP per hour through the same Upstash database as prayers (it
refuses in production without Upstash), never logged, and stored in
`public.feedback`. That table is anonymous and **write-only**: the site's key
may insert and nothing else. Read it in the Supabase dashboard
(Table Editor → `feedback`, or SQL). A check constraint refuses
`request_text`/`response_text` unless `include_content` is true, so the
server drops content when sharing is off and the database refuses it too.

Useful queries:

```sql
-- How prayers are landing, by day
select date_trunc('day', created_at) as day, rating, count(*)
from feedback where kind = 'prayer' group by 1, 2 order by 1 desc;

-- Which problems come up most
select unnest(issues) as issue, count(*) from feedback
where kind = 'prayer' group by 1 order by 2 desc;

-- Notes people chose to share in full
select created_at, issues, message, request_text, response_text, scripture_refs
from feedback where include_content order by created_at desc;
```

## Security headers

[`next.config.ts`](next.config.ts) sends a Content Security Policy on every
response allowing only `fonts.gstatic.com`, the Supabase project URL and
Cloudflare Turnstile as third parties, plus HSTS, `frame-ancestors 'none'`
(and `X-Frame-Options: DENY`), `X-Content-Type-Options: nosniff`, a strict
referrer policy and a locked-down permissions policy.

## Environment

Every variable, with a comment on where it comes from, is in
[`.env.example`](.env.example). Nothing secret is in `NEXT_PUBLIC_*`.

## CI

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) starts a local
Supabase stack on the runner (which applies every migration and the seed),
runs lint, typecheck, unit, integration, build and Playwright, then — on pull
requests — pushes the migrations to a preview database, and on `main` pushes
migrations and auth config to production. Secrets: `SUPABASE_ACCESS_TOKEN`,
`SUPABASE_PROJECT_REF` / `SUPABASE_PREVIEW_PROJECT_REF`, the DB passwords,
`RESEND_API_KEY` and the Google OAuth client.

A second job runs the retrieval evals when the prompt, the retrieval code,
the corpus manifest or the golden set changes. It skips itself unless
`EVAL_SUPABASE_URL`, `EVAL_SUPABASE_SERVICE_ROLE_KEY` and a model key are
configured, because it needs an ingested corpus to measure anything. The
`reviewed: false` gate runs as its own step on every build.

## Retrieval and authoring

How to test all of the AI features, locally and on the deployed site, is in
[docs/testing-ai.md](docs/testing-ai.md).

Two things run on the corpus of source texts: a local authoring tool that
drafts question-and-answer pages with real citations, and a small scripture
lookup on the prayer route. [docs/retrieval.md](docs/retrieval.md) is the
full account; the short version:

```bash
npm run embed:install                               # once: the local embedder, ~300 MB
npm run corpus:fetch                                # public-domain texts into sources/, licence-checked
npm run ingest -- --list                            # what sources/manifest.json holds
npm run ingest -- --dry-run sources/<path>          # how a text would chunk
npm run ingest -- sources/<path>                    # chunk, embed locally, store
npm run search -- "Is it okay to doubt God?"        # retrieval only, no model key
npm run authoring -- draft "Is it okay to doubt God?"
npm run authoring -- review                         # drafts nobody has read yet
npm run eval                                        # the 40-question golden set
```

Three things are worth knowing before touching any of it.

- **Nothing gets into the corpus that is not in
  [`sources/manifest.json`](sources/manifest.json) with a licence tier**, and
  in-copyright books are never ingested at all: they exist as a title to point
  at in further reading. The database refuses to store them, not just the
  script.
- **Every citation is built from a chunk that was in the prompt.** A label
  that resolves to nothing makes the draft invalid, and the command exits
  non-zero.
- **`npm run build` refuses to publish a file with `reviewed: false`.** The
  authoring tool writes that line; only a person reading the draft removes it.

Embeddings are computed locally (`BAAI/bge-m3` by default) because DeepSeek
has no embeddings endpoint. The runtime is installed on demand rather than
carried in `package.json`.

## Questions and sermon notes

The step-by-step guide (adding notes and manuals, writing answers, the
inbox, publishing, and ingesting into production) is
[docs/content-guide.md](docs/content-guide.md).

`/ask` lists answered questions and `/ask/<slug>` shows one. Every numbered
marker in an answer jumps to **Where this comes from**, which lists each cited
passage: scripture with its verses, a sermon note with **Read the notes** and
**Download** links, and a public-domain book with a link to its free
edition. The answers are the files `npm run authoring` writes to
`content/questions/`. [`lib/content/questions.ts`](lib/content/questions.ts)
reads them, and refuses to build a page with a `[S3]` that no citation
resolves. Drafts (`reviewed: false`) show in `npm run dev` with a banner, so
you can read them in place. The build gate keeps them off the real site.

**Asking a question.** The box at the top of `/ask` matches what someone
types against the published answers and the notes and manuals, **in their
browser** ([`lib/content/match.ts`](lib/content/match.ts)), and shows the
closest. Nothing typed leaves the device unless they press **Send my
question** with its consent box ticked (unticked by default). Crisis language
shows the support lines at once. A sent question goes to `POST /api/questions`
and into `public.question_requests`: anonymous, write-only from the site,
refused by the database without consent, rate limited to 5 per IP per hour,
and never logged. Read and answer them from your machine:

```bash
npm run authoring -- inbox                       # waiting questions, crisis-flagged first (--all for every one)
npm run authoring -- draft --request c28d0cf7    # draft an answer; marks the request answered
npm run authoring -- draft --request c28d0cf7 "Your own wording of the question"
npm run authoring -- dismiss c28d0cf7            # set one aside
```

The question's wording is published with its answer, so reword anything
personal. Nothing deletes old requests yet; decide how long to keep them and
say so in the privacy notice.

**Sermon notes, key truths and training manuals** live in
`content/notes/<slug>.md`, one file per note. Turn a PDF into one with

```bash
npm run notes:import -- path/to/notes.pdf                       # a sermon
npm run notes:import -- manual.pdf --kind manual --title "…"    # a long teaching document
```

which copies the PDF into `content/notes/files/` for download and rebuilds
its headings, paragraphs and lists as Markdown. It names any page holding a
table: columns come out interleaved, so rewrite those parts by hand. A
scanned PDF has no text to read and is refused. Or copy
[`content/notes/_template.md`](content/notes/_template.md), which lists every
frontmatter field. The same file does three jobs:

1. **It is in the library.** The manifest's `myfaithexperience-notes` source
   (licence `own`) reads `content/notes/`, so
   `npm run ingest -- --source myfaithexperience-notes` makes the notes
   retrievable and citable. Re-run it after adding or editing a note. The
   note's body is what answers draw on, not its frontmatter, so put the key
   truths in the text. Its `##` headings become the place a citation points
   to: "Rest for the weary, Key truths".
2. **It is published** at `/notes/<slug>` with a download (a manual, at
   `/learn/<slug>`, read a chapter at a time; notes with
   `collection: celebration-church` are grouped under the church on
   `/learn`). With `file: name.pdf` in the frontmatter and the file in
   `content/notes/files/`, readers download that original (PDF, DOCX, DOC,
   PPTX, TXT or MD). Without it, they get the note as plain text.
3. **Its `keywords` route questions to it.** A question that uses one, such
   as "Mecca", "Qur'an" or "five times a day" for the Finding Salaam manual,
   keeps up to three places for that note's best passages when an answer is
   drafted (and in `npm run search` and the evals), and finds the note and
   every answer citing it in the ask box. Keywords are lower case; a
   trailing `*` matches any ending, so `muslim*` matches "Muslims".

A citation finds its note by title, so titles must be unique. Renaming a
note means re-ingesting it and re-reading the answers that cite it; the
build fails, naming the answer, until you do. Answers drafted before this
change carry no structured citations. Their Sources block is shown as plain
labels, and re-drafting them adds the verses and links.

## The assessment

Content is data, not code: all 25 questions live in
[`content/assessment/v1.json`](content/assessment/v1.json), each with a
`role` that decides scoring — `scored` (scale 0/25/50/75/100 or explicit
statement values), `breadth` (positives selected ÷ positives available),
`tags` (emits struggle slugs, unscored) or `context` (Q21 → `doubtFrequency`,
unscored). Scoring is one pure function,
[`lib/assessment/score.ts`](lib/assessment/score.ts), unit-tested for every
mapping, every band boundary and the focus-area tie-break; the results page,
the sample card and the journey bars all render from it (via
`resultFromRow`, which prefers a row's stored derived results when its
answers aren't on this device).

## Adding a prayer

1. Create `content/prayers/<slug>.mdx`:

   ```mdx
   ---
   title: A prayer for weary mornings
   topics:
     - anxiety
   reference: Lamentations 3:22–23
   excerpt: The first line or two, shown on cards.
   ---

   The full prayer text.
   ```

2. `topics` must use slugs from [`lib/content/topics.ts`](lib/content/topics.ts)
   (the 14 designed pills). That's it — the prayers grid, the detail page,
   the per-topic SEO pages, the sitemap and the results-page recommendations
   all pick it up at build time.

## Content that still needs its owner

The wording in [`content/results/copy.json`](content/results/copy.json)
(focus-card copy per area/tag and the doubt-frequency notes) is **draft
placeholder copy** except for the two lines that come straight from the
mockups. The fallback prayer in `lib/prayer/generate.ts` (used only when the
model fails for someone in distress) and the crisis-card wording are drafts
too. `/resources` is a designed placeholder awaiting content. `/ask` has
one answer so far, and `content/notes/` holds only the template.

[`content/scripture/themes.json`](content/scripture/themes.json), which decides
which passages a prayer may cite for each situation, is a first editorial
pass. Every passage in it was checked against the World English Bible text,
but the choices are yours to make. `npm run search -- --check-themes --text`
prints them all.

[`content/voice/authoring-prompt.md`](content/voice/authoring-prompt.md) is a
first pass at the answering voice, including three worked examples written to
demonstrate the register rather than to be published. Edit it and re-run
`npm run eval` to see what moved. The corpus itself is not in git: `sources/`
holds the manifest until someone puts the texts beside it.
