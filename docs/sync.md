# Sync: the outbox, the merge, and the conflict rule

Faith Experience works entirely in the browser. All personal data lives in IndexedDB
(Dexie) and every feature works offline with no account. Signing in adds one
thing: the same data on your other devices. The server is a sync target and
an inference endpoint, nothing more.

This document explains the three functions in [`lib/store/sync.ts`](../lib/store/sync.ts),
which are the whole contract between browser and server.

```
flushOutbox()            push queued local changes
pullAll()                fetch every server row for this user into Dexie
mergeGuestIntoAccount()  first sign-in only: upload every local row, adopt the account
```

## Tables

One Postgres table per Dexie table. Columns are the snake_case spelling of the
Dexie fields, so [`lib/store/sync/codec.ts`](../lib/store/sync/codec.ts) is a
rename, not a translation.

| Dexie             | Postgres            | Unique key                        |
|-------------------|---------------------|-----------------------------------|
| `assessments`     | `assessments`       | `id`                              |
| `bookmarks`       | `bookmarks`         | `(user_id, item_type, item_slug)` |
| `books`           | `saved_books`       | `(user_id, book_slug)`            |
| `activity`        | `activity_days`     | `(user_id, day)`                  |
| `generatedPrayers`| `generated_prayers` | `id`                              |

`kv` and `outbox` are device-local and never leave the browser. `profiles`
exists only on the server (a cached copy of the name and consent flag lives in
`kv`).

Every synced row carries `updatedAt` locally and `updated_at` on the server.

## The outbox

Every local write (`lib/store/*.ts`) appends a marker `{ table, key }` to the
`outbox` table after the row itself is written. The marker is the only thing
the outbox needs: at flush time the **live local row** is read again, so

- repeated edits to one row collapse into one upsert,
- a put followed by a delete becomes a delete (the row is gone),
- a delete followed by a put becomes an upsert (the row is back).

`flushOutbox()`:

1. Does nothing for guests, and nothing until the merge has adopted this
   account (`kv.ownerUserId === auth.uid()`).
2. Reads the profile (for the consent flag), then for each table: upserts the
   live rows in batches of 100 on the table's unique key, deletes the missing
   ones, and only then removes that table's markers.
3. Throws on network failure. The scheduler catches it and retries with
   exponential backoff (2 s → 5 min). The UI never awaits a flush.

The scheduler ([`lib/store/sync/scheduler.ts`](../lib/store/sync/scheduler.ts))
flushes on every local write (debounced), when the browser comes back online,
when the tab becomes visible, and once a minute. It also pulls when the last
pull is older than five minutes.

## The merge

`mergeGuestIntoAccount()` runs on every sign-in event and is a no-op once the
account has been adopted. The first time:

1. If this browser's data was already merged into a **different** account, the
   local data is wiped first. Local data never crosses accounts.
2. Every row of every table is uploaded in batches of 100 with `user_id` set,
   as upserts on the unique keys above. Running it twice therefore produces
   no duplicates.
3. Only after the last batch succeeds: outbox markers up to that point are
   dropped, `kv.ownerUserId` is set, and the guest id is deleted. A merge that
   dies halfway leaves nothing adopted, so the next attempt starts again from
   the top — safely, because step 2 is idempotent.
4. `pullAll()` brings down whatever the account already had from other
   devices.

No `guest_id` exists server-side. Guest rows exist only in the browser.

## The conflict rule

**Last write wins by `updated_at`.** This is single-user personal data; nothing
cleverer is needed.

- Server side, a `BEFORE UPDATE` trigger (`lww_guard`) skips any incoming row
  whose `updated_at` is older than the stored one. A stale upload is simply
  ignored.
- Client side, `pullAll()` replaces a local row only when the remote copy is
  newer, and never touches a row that still has a pending outbox marker (the
  local edit will win on the next flush).
- A local row that no longer exists on the server, and has no pending marker,
  was deleted on another device and is removed locally too.

## Assessment answers and consent

`assessments.answers` — the raw per-question responses — records religious
beliefs and is sensitive personal data under section 30 of the Nigeria
Data Protection Act 2023. Everything else on
the row (`scores`, `levels`, `overall`, `focus_areas`, `tags`,
`doubt_frequency`) is derived and syncs by default.

- The codec sends `answers: null` unless the profile carries
  `consent_faith_answers_at`. Postgres enforces the same rule in a trigger, so
  a buggy or malicious client cannot store answers without consent.
- Ticking the (unticked-by-default) box on `/account` calls
  `set_answers_consent(true)` and re-queues every local assessment so the
  answers upload. Unticking calls `set_answers_consent(false)`, which nulls
  every stored `answers` column for that user in the same transaction. The
  copies on the user's own devices are untouched.
- A completed assessment pulled to a new device without consent has no
  answers, so `resultFromRow()` renders the profile from the stored derived
  fields. An **unfinished** attempt without answers cannot be resumed
  elsewhere and is skipped on pull; cross-device resume needs consent.
- `pullAll()` never lets a consent-less server copy erase answers a device
  already has.

## Sign-out and deletion

Signing out flushes what it can, wipes every local table, and ends the
session. A shared device therefore never carries one person's journey into
the next sign-in; the account keeps everything. The account page warns when
unsynced changes would be lost.

Deleting the account calls `delete_my_account()`, which deletes the
`auth.users` row and cascades through every table, then wipes the device and
signs out.
