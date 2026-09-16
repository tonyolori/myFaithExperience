import { db } from "./db";

const GUEST_KEY = "guestId";

function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `g-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

let cached: string | null = null;

/**
 * Anonymous guest id, created on first visit and kept in IndexedDB
 * (never a cookie — nothing identifying leaves the browser).
 */
export async function getGuestId(): Promise<string | null> {
  if (cached) return cached;
  try {
    const row = await db.kv.get(GUEST_KEY);
    if (row) {
      cached = row.value;
      return cached;
    }
    const id = newId();
    await db.kv.put({ key: GUEST_KEY, value: id });
    cached = id;
    return id;
  } catch {
    return null;
  }
}
