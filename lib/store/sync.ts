/**
 * Sync layer — stubs only in this build.
 *
 * This is the single seam for a future backend: a later pass swaps these
 * stubs for real network calls without touching any other store module.
 * Every local mutation already lands in the `outbox` table (see db.ts),
 * so `flushOutbox` has everything it needs to replay.
 */
import { db } from "./db";

/** Push pending local writes to the remote target. No-op in this build. */
export async function flushOutbox(): Promise<void> {
  // Future: read db.outbox in seq order, POST each entry, delete on ack.
}

/** Pull remote state into IndexedDB. No-op in this build. */
export async function pullAll(): Promise<void> {
  // Future: fetch remote snapshot and merge into local tables.
}

/**
 * Merge the anonymous guest's local data into a signed-in account.
 * No-op in this build.
 */
export async function mergeGuestIntoAccount(): Promise<void> {
  // Future: send guest data keyed by guest id, then adopt the account id.
  void db;
}
