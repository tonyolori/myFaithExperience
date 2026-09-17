import { db } from "./db";
import { KV } from "./kv";
import { uuid } from "./ids";

let cached: string | null = null;

/**
 * Anonymous guest id, created on first visit and kept in IndexedDB
 * (never a cookie — nothing identifying leaves the browser).
 *
 * Once the guest's data has been merged into an account the id is removed
 * and this returns null; signed-in requests identify with the session instead.
 */
export async function getGuestId(): Promise<string | null> {
  if (cached) return cached;
  try {
    const row = await db.kv.get(KV.guestId);
    if (row) {
      cached = row.value;
      return cached;
    }
    const owner = await db.kv.get(KV.ownerUserId);
    if (owner) return null;
    const id = uuid();
    await db.kv.put({ key: KV.guestId, value: id });
    cached = id;
    return id;
  } catch {
    return null;
  }
}

/** Forget the in-memory guest id (after a merge or a local wipe). */
export function resetGuestCache(): void {
  cached = null;
}
