/**
 * A small in-process cache with a time limit.
 *
 * Used for one thing: scripture lookups on the prayer path, where the same
 * few situations come round repeatedly and the answer (public-domain
 * scripture) is the same for everyone.
 *
 * It is in memory on purpose. Keys are a hash of the derived search terms,
 * never the message somebody typed, values are public-domain verses, and
 * nothing is written to disk or to Redis. The route's promise is that a
 * person's words are not logged or persisted; a cache that outlived the
 * process, or that could be read by anything else, would chip at that.
 */
export class TtlCache<T> {
  private readonly entries = new Map<string, { value: T; expires: number }>();

  constructor(
    private readonly maxEntries = 200,
    private readonly ttlMs = 10 * 60 * 1000,
  ) {}

  get(key: string, now = Date.now()): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expires <= now) {
      this.entries.delete(key);
      return undefined;
    }
    // Re-insert so the least recently used entry is the first one out.
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T, now = Date.now()): void {
    if (this.entries.has(key)) this.entries.delete(key);
    this.entries.set(key, { value, expires: now + this.ttlMs });
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next();
      if (oldest.done) break;
      this.entries.delete(oldest.value);
    }
  }

  get size(): number {
    return this.entries.size;
  }

  clear(): void {
    this.entries.clear();
  }
}
