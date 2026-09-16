# Rooted

A Christian spiritual growth website: a 25-question spiritual assessment,
written prayers grounded in Scripture, and a quiet dashboard of your journey.

**Browser-first, account-optional.** Everything works with no account and no
network. All personal data — assessment answers, results, bookmarks, saved
books, reading progress, activity days — lives in the browser under an
anonymous guest id. There is no backend in this build.

## Running it

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # production build
npm test           # unit + component tests (Vitest)
npm run test:e2e   # end-to-end tests (Playwright; builds and serves on :3100)
```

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
lib/store/db.ts          Dexie schema + `outbox` table for future sync
lib/store/guest.ts       anonymous guest UUID, created on first visit (IndexedDB, not a cookie)
lib/store/assessment.ts  start, answer, goto, complete, latest, inProgress
lib/store/bookmarks.ts   toggle(slug), list()
lib/store/books.ts       save, toggleDone, remove, setProgress
lib/store/activity.ts    markToday(), thisWeek()
lib/store/sync.ts        stubs: flushOutbox(), pullAll(), mergeGuestIntoAccount()
```

Every mutation also appends to the `outbox` table, so a later sync pass only
needs to fill in the three stubs in `lib/store/sync.ts` — no other module
should change when a backend arrives.

`markToday()` fires on any meaningful action (answering a question, opening
a prayer, marking a chapter) and drives the week dots on My Journey. They
are activity days, not a streak.

Zustand holds in-memory UI state only: the assessment flow
(`lib/state/assessmentFlow.ts`) and toasts (`lib/state/toast.ts`).

## The assessment

Content is data, not code: all 25 questions live in
[`content/assessment/v1.json`](content/assessment/v1.json), each with a
`role` that decides scoring — `scored` (scale 0/25/50/75/100 or explicit
statement values), `breadth` (positives selected ÷ positives available),
`tags` (emits struggle slugs, unscored) or `context` (Q21 → `doubtFrequency`,
unscored). Scoring is one pure function,
[`lib/assessment/score.ts`](lib/assessment/score.ts), unit-tested for every
mapping, every band boundary and the focus-area tie-break; the results page,
the sample card and the journey bars all render from it.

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
mockups. Edit that file freely; no code changes needed. `/ask` and
`/resources` are designed placeholders awaiting content, and the "prayer
written for your situation" box is rendered but disabled until its server
route exists.
