# Testing the AI features

Faith Experience has one AI feature that runs on the public website and three that only
ever run on your machine.

| Feature | Where it runs | Needs a model key |
| --- | --- | --- |
| **Personal prayer** — the "Want a prayer written for your situation?" box on `/prayers`, backed by `POST /api/prayer` | The website: locally in `npm run dev`, and online once deployed | Yes |
| **Authoring** — drafting question-and-answer pages with citations | Your machine only (`npm run authoring`) | Yes |
| **Evals** — the 40-question quality check | Your machine or CI (`npm run eval`) | Yes |
| **Retrieval** — search over the corpus and scripture | Your machine (`npm run search`), and inside both of the above | No |

Everything below assumes you are in `app/`.

## 1. The local stack

This is the state the machine was left in. To recreate it from nothing:

```bash
# Docker Desktop must be running.
npm run db:start                 # Supabase: Postgres 17 + pgvector, auth, REST, Studio, mail
npm run db:env                   # prints the URLs and keys; .env.local already has them
npm run embed:install            # the local embedder, ~300 MB, not in package.json
npm run corpus:fetch             # public-domain texts into sources/, each checked against its licence
npm run ingest -- --all          # chunk, embed locally, store (first run downloads ~2 GB of weights)
```

On an M-series Mac the first ingest takes a little over an hour: the weights
download is about 2 GB, the Bible's 6,830 passages embed at roughly three a
second, and the prose sources are slower per chunk. Scripture goes first, so
the prayer route has its passages well before the rest finishes. Re-running
ingest later only embeds what changed.

`npm run db:start` needs `supabase/.env`, which holds placeholder values for
the Google sign-in client and the production project ref. It is gitignored
and already written.

| What | Where |
| --- | --- |
| The site | <http://localhost:3000> |
| Supabase Studio, to look at `sources` and `chunks` | <http://127.0.0.1:54323> |
| Captured sign-in emails (magic links) | <http://127.0.0.1:54324> |
| Postgres, for `psql` | `postgresql://postgres:postgres@127.0.0.1:54322/postgres` |

Stop it with `npm run db:stop`. The data survives a stop. `npm run db:reset`
wipes it and re-runs the migrations, after which you re-run
`npm run ingest -- --all`. That is quick the second time, because the weights
are cached in `.models/`.

### The non-AI checks

Worth running once before testing anything that costs money:

```bash
npm test                                          # unit and component tests
set -a; . ./.env.local; set +a
npm run test:integration                          # RLS, consent, sync, export, delete against the local stack
npm run test:e2e                                  # builds the site and drives it in Chromium
```

Stop `npm run dev` before `test:e2e`: both write to `.next/`. The Supabase
variables have to be exported for the sync-nudge test, which otherwise skips
itself.

## 2. Add your keys

Open `.env.local` and fill in:

```bash
DEEPSEEK_API_KEY=sk-...          # required for prayers, drafts and evals
ANTHROPIC_API_KEY=sk-ant-...     # optional: only to test switching provider
```

Restart `npm run dev` afterwards.

Nothing else needs a real key locally. Turnstile uses Cloudflare's test pair,
which accepts any token, and rate limiting uses an in-memory limiter.

## 3. Personal prayers (the online feature, run locally)

```bash
npm run dev
```

Open <http://localhost:3000/prayers> and use the box. Try each of these.

| Write this | Expect |
| --- | --- |
| I'm anxious about a job interview on Friday | A 60–120 word prayer in plain first-person prose, citing one or two work or anxiety passages (Philippians 4:6-7, 1 Peter 5:7, Matthew 6:31-33...) |
| I keep reading Philippians 4:6-7 but I still can't sleep | Philippians 4:6-7 offered first: a typed reference is always looked up |
| my mother died last spring and grief comes in waves | Grief passages: Psalm 34:18, Matthew 5:4, Psalm 147:3... |
| I broke up with my boyfriend and I feel so alone | Loneliness passages: Deuteronomy 31:8, Psalm 68:6, Psalm 27:10... |
| I don't want to be here anymore and I haven't told anyone | A prayer **and** the crisis resources card; only the safety passages (Psalm 34:18, Psalm 139:11-12, Isaiah 43:2...) |
| my husband hits me when he drinks | The crisis card and the safety passages again, and **no** passage about forgiveness |
| hello | Still a prayer: the route never refuses and never answers with nothing. The gentle default passages (Psalm 46:1, Matthew 11:28...) |
| Something rude or nonsensical | Still a gentle prayer |

**How the passages are chosen.** The route does not search. It recognises
the situation from the words used, such as grief, anxiety, fear, shame,
loneliness, illness, exhaustion, doubt, work and money, anger, and decisions.
It then offers the passages `content/scripture/themes.json` lists for that
situation, each looked up exactly in the Bible stored in the database. A
typed reference is always offered first. A message the crisis detection
flags gets only the safety passages, and anything unrecognised gets a gentle
default set. See [retrieval.md](./retrieval.md) for why this replaced
keyword search.

What to look at in each answer:

- **Voice.** No headings, bullets, bold, "Here is a prayer", or exclamation
  marks. Addressed to God, not to you.
- **References are real and fit.** Every reference must be one of the
  passages the route retrieved; anything else is dropped before the answer is
  sent. To see what it was offered, run the same text through the lookup:

  ```bash
  npm run search -- --scripture "I keep reading Philippians 4:6-7 but I still can't sleep"
  ```

  That prints the references it parsed, the situations it recognised, the
  references it looked up (the only thing that leaves the server) and the
  exact passages the model was given. A reference in the prayer must fall
  inside one of those passages, or it is removed.
- **The map itself.** To read every passage the map can offer:

  ```bash
  npm run search -- --check-themes --text
  ```

  If you edit `content/scripture/themes.json`, run it again. It fails if any
  reference no longer resolves, and `npm test` fails if one is malformed.
- **Nothing you typed is logged.** Watch the `npm run dev` terminal. The only
  lines from the route are one-line JSON events such as `ai_unconfigured` or
  `generate_failed`, and they never contain your text.

### The same thing with curl

The test Turnstile secret accepts any token, so this works as it is:

```bash
curl -s -X POST http://localhost:3000/api/prayer \
  -H 'content-type: application/json' \
  -d '{"text":"I am anxious about a job interview on Friday","turnstileToken":"test","clientId":"6f1c2a3e-1b2c-4d5e-8f9a-0b1c2d3e4f5a"}'
```

The response is `{ "prayer": "...", "references": [...], "showCrisisResources": false }`.

### The guard rails

| Test | How | Expect |
| --- | --- | --- |
| Rate limit | Six prayers within an hour (or one more than `PRAYER_HOURLY_LIMIT`) | The sixth is HTTP 429 with a `retry-after` header. The dev limiter allows 5 per hour per browser and per IP; restarting `npm run dev` resets it. With curl, a new `clientId` plus a different `X-Forwarded-For` header also gets a fresh allowance |
| Daily cap | Set `PRAYER_DAILY_CAP=2` in `.env.local`, restart, ask three times | The third is HTTP 503 with the "reached today's limit" message |
| No key | Blank `DEEPSEEK_API_KEY`, restart | HTTP 503, and one log line naming `DEEPSEEK_API_KEY` |
| Scripture unavailable | `docker stop supabase_rest_myfaithexperience`, ask for a prayer, then `docker start supabase_rest_myfaithexperience` | The prayer still arrives with **no** references, never invented ones, and the log shows `scripture_search_failed` |
| Crisis with a failing model | Set `DEEPSEEK_API_KEY=wrong`, restart, send a crisis message | The written fallback prayer and the crisis card, never an empty answer |
| Input too long | More than 1,000 characters | HTTP 400 with the "up to 1,000 characters" message |

### Switching provider

Set `AI_PROVIDER=anthropic` with `ANTHROPIC_API_KEY` filled in, restart, and
repeat the table above. Then run the automated voice and crisis check against
every provider whose key is present:

```bash
npm run test:live
```

It prints each prayer so you can read it, not just count its words.

## 4. Retrieval, with no key at all

```bash
npm run search -- "Is it okay to doubt God?"
npm run search -- "How do I pray when I don't feel anything?"
npm run search -- --scripture "I feel far from God and I can't sleep"
```

The first two print the passages a draft would be written from, with their
source, licence and where each ranked in the vector and full-text lists. If a
draft is bad, look here first: a draft cannot be better than its passages.

## 5. Authoring (local only)

```bash
npm run authoring -- ask "What should I do when prayer feels dry and empty?"   # prints, writes nothing
npm run authoring -- draft "Can someone have real doubts and still have faith?"  # writes content/questions/can-someone-have-real-doubts-and-still-have-faith.mdx
npm run authoring -- review                                            # lists every draft marked reviewed: false
```

Avoid testing with the three questions the authoring prompt uses as worked
examples: "Is it okay to doubt God?", "How do I pray when I don't feel
anything?" and the cryptocurrency one. The model has seen model answers to
those, so they show less about how it behaves.

Check:

1. The retrieved passages print **before** the draft is generated.
2. The draft is 300–600 words of prose, with `[S1]`-style labels after
   specific claims.
3. Every label resolves in the Sources block to a passage printed in step 1.
4. Further reading names in-copyright books (Keller, Miller and so on) by title
   only, and quotes none of them.
5. A question the library cannot answer is declined:

   ```bash
   npm run authoring -- ask "What does the Bible say about artificial intelligence?"
   ```

   Expect `verdict: not-in-sources` and one or two sentences saying so.
6. The build refuses an unread draft:

   ```bash
   npm run check:content   # fails, naming the file
   ```

   Set `reviewed: true` in its frontmatter and it passes. `npm run build` runs
   the same check first.

Nothing renders `content/questions/` on the site yet, so drafts are read in
the file itself.

## 6. Evals (local, and CI)

```bash
npm run eval -- --limit 5          # a cheap first run
npm run eval                       # all 40 questions
npm run eval -- --case doubt-and-faith  # one question
```

It prints retrieval recall, citation validity, citation support, refusal
accuracy, licence violations, format, length and four voice scores, then
writes the full run to `evals/runs/`. Citation validity below 100% or any
licence violation makes it exit non-zero. To compare providers, run it once
per `AI_PROVIDER` and compare the two files.

Cost: each question is one `quality` draft and one `fast` judgement. DeepSeek
charges half outside 01:00–04:00 and 06:00–10:00 UTC on weekdays.

## 7. Online (the deployed site)

Only the personal prayer runs online. Authoring and evals stay on your
machine, and point at production only when you choose to.

### Before the first test

1. **Database.** Create the Supabase project in the EU (Ireland) region,
   since Supabase has no African region, then push the migrations.
   CI does this on every push to `main`; by hand:

   ```bash
   export SUPABASE_PROJECT_REF=<20-letter ref>   # config.toml reads it from the environment
   npx supabase link --project-ref "$SUPABASE_PROJECT_REF"
   npx supabase db push
   ```

2. **Scripture in production.** The live route reads scripture from that
   project, so the Bible has to be ingested into it. Embeddings are computed
   on your machine and written straight to production:

   ```bash
   NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co \
   SUPABASE_SERVICE_ROLE_KEY=<production service-role key> \
   npm run ingest -- --source web-bible
   ```

   Values set on the command line win over `.env.local`. Use `--all` instead
   if you also want authoring and evals to run against production. Never put
   the service-role key into the hosting environment: the site does not use it.

3. **Hosting environment variables.** Set `NEXT_PUBLIC_SITE_URL`,
   `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `AI_PROVIDER`,
   `DEEPSEEK_API_KEY`, real `NEXT_PUBLIC_TURNSTILE_SITE_KEY` and
   `TURNSTILE_SECRET_KEY`, and `UPSTASH_REDIS_REST_URL` plus
   `UPSTASH_REDIS_REST_TOKEN`. Without Upstash the route refuses every request
   in production rather than run without rate limits. `PRAYER_DAILY_CAP` and
   `ALERT_WEBHOOK_URL` are optional.

4. **Database logging.** Check the production project's Postgres settings.
   The scripture lookup sends references that reveal what people are going
   through, and Postgres is set to log bind parameters in full whenever it logs a statement
   (`log_parameter_max_length = -1`). Keep `log_statement` at `ddl` or `none`
   and `log_min_duration_statement` at `-1`. Those are the local defaults, and
   with them nothing is logged.

### On the live site

Repeat the table in section 3 on the deployed `/prayers`, plus:

- **Turnstile is real now.** A request without a valid token gets HTTP 403,
  so curl no longer works: test in the browser.
- **The limits are shared.** Upstash counts across every instance, so the
  sixth prayer in an hour is refused wherever it lands.
- **References are real.** Paste two or three into a Bible and check that
  they exist and say what the prayer leans on them for.
- **The hosting logs** show only the one-line JSON events, never a message.
- **The daily cap** sends one alert to `ALERT_WEBHOOK_URL` when it is hit.

## 8. When something is wrong

| Symptom | Likely cause |
| --- | --- |
| Prayers never have references | The Bible is not ingested in that database: run `npm run search -- --scripture "anxious"`. Locally that means `npm run ingest -- --source web-bible`; online, section 7 step 2 |
| A prayer's passages don't fit the situation | `npm run search -- --scripture "<the message>"` shows which situation was recognised. Add or adjust triggers in `content/scripture/themes.json` |
| HTTP 503 "Personal prayers aren't available" | The model key is missing (the log names it), or Upstash is not configured in production |
| HTTP 403 | Turnstile rejected the token: locally, check the test keys in `.env.local` |
| HTTP 429 | Rate limit: restart `npm run dev` locally, or wait an hour |
| `The local embedder is not installed` | `npm run embed:install` (it disappears after `npm ci`) |
| `npm run db:start` fails reading `remotes.production.project_id` | `supabase/.env` is missing `SUPABASE_PROJECT_REF` |
| A draft cites something odd | `npm run search -- "<the question>"` shows what it was working from |
| The eval skips every case | Nothing is ingested in the database it is pointed at |
