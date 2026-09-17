/**
 * Sync layer — the whole contract between browser and server.
 *
 *   flushOutbox()            push queued local changes
 *   pullAll()                fetch every server row for this user into Dexie
 *   mergeGuestIntoAccount()  first sign-in: upload every local row, adopt the account
 *
 * Rules (see docs/sync.md):
 *   - The browser is the source of truth. Nothing here blocks the UI and
 *     nothing here throws to the user; the scheduler retries with backoff.
 *   - Conflicts: last write wins by updatedAt. Postgres enforces the same
 *     rule in a trigger, so a stale upload is simply skipped.
 *   - Raw assessment answers are never uploaded unless the profile carries
 *     consent_faith_answers_at. Postgres enforces that too.
 */
import { db, SYNC_TABLES, type SyncTable } from "./db";
import { KV, kvDelete, kvGet, kvSet } from "./kv";
import { resetGuestCache } from "./guest";
import { wipeLocal } from "./local";
import { SPECS } from "./sync/codec";
import type { Remote, RemoteProfile } from "./sync/remote";

const BATCH = 100;

// ---------------------------------------------------------------------------
// Remote wiring
// ---------------------------------------------------------------------------

let remoteFactory: () => Remote | null = () => null;

/** Install the server adapter (the app does this once at bootstrap). */
export function configureRemote(factory: () => Remote | null): void {
  remoteFactory = factory;
}

function getRemote(): Remote | null {
  try {
    return remoteFactory();
  } catch {
    return null;
  }
}

/** Cached profile for the UI (name, consent). Updated on every sync. */
export interface CachedProfile {
  displayName: string | null;
  consentFaithAnswersAt: string | null;
}

async function cacheProfile(profile: RemoteProfile | null): Promise<void> {
  if (!profile) return;
  const cached: CachedProfile = {
    displayName: profile.displayName,
    consentFaithAnswersAt: profile.consentFaithAnswersAt,
  };
  await kvSet(KV.profile, JSON.stringify(cached));
}

export async function getCachedProfile(): Promise<CachedProfile | null> {
  const raw = await kvGet(KV.profile);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as CachedProfile;
  } catch {
    return null;
  }
}

async function context(remote: Remote) {
  const user = await remote.currentUser();
  if (!user) return null;
  const owner = await kvGet(KV.ownerUserId);
  return { user, owner };
}

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

// ---------------------------------------------------------------------------
// flushOutbox
// ---------------------------------------------------------------------------

let flushing: Promise<void> | null = null;

/**
 * Push queued local changes. The outbox holds dirty markers (table + key);
 * the live local row is read at send time, so a put-then-delete becomes a
 * delete and repeated edits collapse into one upsert. Markers are removed
 * only after the server acknowledged that table's batch. Throws on failure
 * so the scheduler can back off; callers in the UI never await this.
 */
export function flushOutbox(): Promise<void> {
  if (!flushing) {
    flushing = doFlush().finally(() => {
      flushing = null;
    });
  }
  return flushing;
}

async function doFlush(): Promise<void> {
  const remote = getRemote();
  if (!remote) return;
  const ctx = await context(remote);
  if (!ctx || ctx.owner !== ctx.user.id) return; // not merged yet, or another account's data

  const entries = await db.outbox.orderBy("seq").toArray();
  if (entries.length === 0) return;

  const profile = await remote.getProfile(ctx.user.id);
  await cacheProfile(profile);
  const encode = {
    userId: ctx.user.id,
    consent: Boolean(profile?.consentFaithAnswersAt),
  };

  for (const table of SYNC_TABLES) {
    const mine = entries.filter((e) => e.table === table);
    if (mine.length === 0) continue;
    const keys = Array.from(new Set(mine.map((e) => e.key)));
    const spec = SPECS[table];

    const rows = await Promise.all(keys.map((k) => db.table(table).get(k)));
    const puts: Record<string, unknown>[] = [];
    const dels: string[] = [];
    rows.forEach((row, i) => {
      if (row) puts.push(spec.toRemote(row, encode));
      else dels.push(keys[i]);
    });

    for (const batch of chunks(puts, BATCH)) {
      await remote.upsert(spec.remote, batch, spec.onConflict);
    }
    if (dels.length) {
      await remote.deleteIn(
        spec.remote,
        ctx.user.id,
        spec.deleteColumn,
        dels,
        spec.deleteFilter,
      );
    }
    await db.outbox.bulkDelete(
      mine.map((e) => e.seq).filter((s): s is number => typeof s === "number"),
    );
  }
  await kvSet(KV.lastFlushAt, String(Date.now()));
}

// ---------------------------------------------------------------------------
// pullAll
// ---------------------------------------------------------------------------

/**
 * Fetch every server row for this user into Dexie. A remote row replaces
 * the local one only when its updatedAt is newer; keys with a pending
 * outbox marker are left alone (the local edit will win on flush). Local
 * rows that no longer exist on the server — and have nothing pending — were
 * deleted on another device and are removed here too.
 */
export async function pullAll(): Promise<void> {
  const remote = getRemote();
  if (!remote) return;
  const ctx = await context(remote);
  if (!ctx || ctx.owner !== ctx.user.id) return;

  const profile = await remote.getProfile(ctx.user.id);
  await cacheProfile(profile);

  for (const table of SYNC_TABLES) {
    await pullTable(remote, ctx.user.id, table);
  }
  await kvSet(KV.lastPullAt, String(Date.now()));
}

async function pullTable(remote: Remote, userId: string, table: SyncTable) {
  const spec = SPECS[table];
  const remoteRows = await remote.selectAll(spec.remote, userId);
  const pending = new Set(
    (await db.outbox.filter((e) => e.table === table).toArray()).map((e) => e.key),
  );
  const store = db.table(table);
  const localRows = (await store.toArray()) as Record<string, unknown>[];
  const localByKey = new Map(localRows.map((r) => [spec.localKey(r), r]));
  const remoteKeys = new Set<string>();

  for (const raw of remoteRows) {
    remoteKeys.add(spec.localKeyOfRemote(raw));
    const incoming = spec.fromRemote(raw);
    if (!incoming) continue;
    const key = spec.localKey(incoming);
    if (pending.has(key)) continue;
    const existing = localByKey.get(key);
    if (!existing) {
      await store.put(incoming);
    } else if (incoming.updatedAt > (existing.updatedAt as number)) {
      await store.put(spec.merge ? spec.merge(existing, incoming) : incoming);
    }
  }

  for (const [key] of localByKey) {
    if (!remoteKeys.has(key) && !pending.has(key)) await store.delete(key);
  }
}

// ---------------------------------------------------------------------------
// mergeGuestIntoAccount
// ---------------------------------------------------------------------------

let merging: Promise<void> | null = null;

/**
 * First sign-in only. Uploads every local row under the signed-in user in
 * batches, then adopts the account (kv.ownerUserId) and drops the guest id,
 * then pulls the account's other-device data down.
 *
 * Idempotent: every upload is an upsert on the table's unique key, and the
 * account is adopted only after the last batch succeeds — so a merge that
 * dies halfway simply runs again from the start next time, and running it
 * twice produces no duplicates. If this browser's data was already merged
 * into a *different* account it is wiped rather than merged: local data
 * never crosses accounts.
 */
export function mergeGuestIntoAccount(): Promise<void> {
  if (!merging) {
    merging = doMerge().finally(() => {
      merging = null;
    });
  }
  return merging;
}

async function doMerge(): Promise<void> {
  const remote = getRemote();
  if (!remote) return;
  const ctx = await context(remote);
  if (!ctx) return;
  if (ctx.owner === ctx.user.id) return; // already merged
  if (ctx.owner && ctx.owner !== ctx.user.id) await wipeLocal();

  const profile = await remote.getProfile(ctx.user.id);
  await cacheProfile(profile);
  const encode = {
    userId: ctx.user.id,
    consent: Boolean(profile?.consentFaithAnswersAt),
  };

  const last = await db.outbox.orderBy("seq").last();
  const maxSeq = last?.seq ?? 0;

  for (const table of SYNC_TABLES) {
    const spec = SPECS[table];
    const rows = await db.table(table).toArray();
    for (const batch of chunks(rows, BATCH)) {
      await remote.upsert(
        spec.remote,
        batch.map((r) => spec.toRemote(r, encode)),
        spec.onConflict,
      );
    }
  }

  // Everything up to maxSeq has just been uploaded; later markers stay.
  await db.outbox.where("seq").belowOrEqual(maxSeq).delete();
  await kvSet(KV.ownerUserId, ctx.user.id);
  await kvDelete(KV.guestId);
  resetGuestCache();

  await pullAll();
}

// ---------------------------------------------------------------------------
// Consent (used by /account). Kept here because it changes what syncs.
// ---------------------------------------------------------------------------

/**
 * Grant or revoke consent to store raw answers. Granting re-queues every
 * local assessment so the answers upload; revoking nulls them server-side
 * (inside the RPC) — the copies on this device are untouched.
 */
export async function setAnswersConsent(granted: boolean): Promise<void> {
  const remote = getRemote();
  if (!remote) throw new Error("Sync is not available");
  const stamp = await remote.setConsent(granted);
  const cached = (await getCachedProfile()) ?? {
    displayName: null,
    consentFaithAnswersAt: null,
  };
  await kvSet(
    KV.profile,
    JSON.stringify({ ...cached, consentFaithAnswersAt: granted ? stamp : null }),
  );
  if (granted) {
    const rows = await db.assessments.toArray();
    for (const row of rows) {
      await db.outbox.add({
        table: "assessments",
        op: "put",
        key: row.id,
        at: Date.now(),
      });
    }
    await flushOutbox();
  }
}
