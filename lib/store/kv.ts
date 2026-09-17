import { db } from "./db";

/** Keys in the local `kv` table. Everything here is device-local state. */
export const KV = {
  /** Anonymous guest id; removed once the data has been merged into an account. */
  guestId: "guestId",
  /** The account this browser's local data belongs to, set by the first merge. */
  ownerUserId: "ownerUserId",
  /** Cached copy of the signed-in user's profile row, as JSON. */
  profile: "profile",
  /** "1" once the sync nudge card has been dismissed. */
  nudgeDismissed: "nudgeDismissed",
  /** Epoch ms of the last successful pullAll(). */
  lastPullAt: "lastPullAt",
  /** Epoch ms of the last successful flushOutbox(). */
  lastFlushAt: "lastFlushAt",
} as const;

export type KvKey = (typeof KV)[keyof typeof KV];

export async function kvGet(key: KvKey): Promise<string | null> {
  try {
    const row = await db.kv.get(key);
    return row?.value ?? null;
  } catch {
    return null;
  }
}

export async function kvSet(key: KvKey, value: string): Promise<void> {
  try {
    await db.kv.put({ key, value });
  } catch {
    // Best-effort.
  }
}

export async function kvDelete(key: KvKey): Promise<void> {
  try {
    await db.kv.delete(key);
  } catch {
    // Best-effort.
  }
}
