import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

/** Per-client and per-IP allowance for /api/prayer; overridable via PRAYER_HOURLY_LIMIT. */
export const PRAYERS_PER_HOUR = 5;
/** Feedback notes per IP per hour: generous for people, a wall for scripts. */
export const FEEDBACK_PER_HOUR = 10;
/** Questions sent from /ask, per IP per hour. */
export const QUESTIONS_PER_HOUR = 5;
/** Hard cap across all users per UTC day; overridable via PRAYER_DAILY_CAP. */
export const DEFAULT_DAILY_CAP = 500;

export interface LimitResult {
  success: boolean;
  /** Epoch ms when the window resets. */
  reset: number;
}

export interface DailyResult {
  allowed: boolean;
  /** True on exactly the request that crossed the cap — fire the alert once. */
  crossed: boolean;
  count: number;
}

export interface FeedbackLimit {
  perIp(ip: string): Promise<LimitResult>;
}

export interface PrayerLimits {
  perClient(key: string): Promise<LimitResult>;
  perIp(ip: string): Promise<LimitResult>;
  daily(): Promise<DailyResult>;
}

export function dailyCap(): number {
  const n = Number(process.env.PRAYER_DAILY_CAP);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_DAILY_CAP;
}

export function prayersPerHour(): number {
  const n = Number(process.env.PRAYER_HOURLY_LIMIT);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : PRAYERS_PER_HOUR;
}

export function utcDay(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function secondsUntilUtcMidnight(now = new Date()): number {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(1, Math.ceil((next - now.getTime()) / 1000));
}

/** Upstash-backed limits; null when the REST credentials aren't configured. */
export function upstashLimits(
  url = process.env.UPSTASH_REDIS_REST_URL,
  token = process.env.UPSTASH_REDIS_REST_TOKEN,
): PrayerLimits | null {
  if (!url || !token) return null;
  const redis = new Redis({ url, token });
  const mk = (prefix: string) =>
    new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(prayersPerHour(), "1 h"),
      prefix,
      analytics: false,
    });
  const client = mk("myfaithexperience:prayer:client");
  const ip = mk("myfaithexperience:prayer:ip");
  return {
    async perClient(key) {
      const r = await client.limit(key);
      return { success: r.success, reset: r.reset };
    },
    async perIp(key) {
      const r = await ip.limit(key);
      return { success: r.success, reset: r.reset };
    },
    async daily() {
      const cap = dailyCap();
      const key = `myfaithexperience:prayer:daily:${utcDay()}`;
      const count = await redis.incr(key);
      if (count === 1) await redis.expire(key, 2 * 86_400);
      return { allowed: count <= cap, crossed: count === cap + 1, count };
    },
  };
}

/** Upstash-backed feedback limit; null when the REST credentials aren't configured. */
export function upstashFeedbackLimit(
  url = process.env.UPSTASH_REDIS_REST_URL,
  token = process.env.UPSTASH_REDIS_REST_TOKEN,
): FeedbackLimit | null {
  if (!url || !token) return null;
  const limiter = new Ratelimit({
    redis: new Redis({ url, token }),
    limiter: Ratelimit.slidingWindow(FEEDBACK_PER_HOUR, "1 h"),
    prefix: "myfaithexperience:feedback:ip",
    analytics: false,
  });
  return {
    async perIp(ip) {
      const r = await limiter.limit(ip);
      return { success: r.success, reset: r.reset };
    },
  };
}

/** Upstash-backed limit on questions sent from /ask; null without credentials. */
export function upstashQuestionLimit(
  url = process.env.UPSTASH_REDIS_REST_URL,
  token = process.env.UPSTASH_REDIS_REST_TOKEN,
): FeedbackLimit | null {
  if (!url || !token) return null;
  const limiter = new Ratelimit({
    redis: new Redis({ url, token }),
    limiter: Ratelimit.slidingWindow(QUESTIONS_PER_HOUR, "1 h"),
    prefix: "myfaithexperience:questions:ip",
    analytics: false,
  });
  return {
    async perIp(ip) {
      const r = await limiter.limit(ip);
      return { success: r.success, reset: r.reset };
    },
  };
}

const HOUR = 3_600_000;

/** A sliding one-hour window kept in memory, keyed by caller. */
function memoryWindow(now: () => number) {
  const windows = new Map<string, number[]>();
  return (key: string, limit: number): LimitResult => {
    const t = now();
    const recent = (windows.get(key) ?? []).filter((x) => t - x < HOUR);
    if (recent.length >= limit) {
      windows.set(key, recent);
      return { success: false, reset: recent[0] + HOUR };
    }
    recent.push(t);
    windows.set(key, recent);
    return { success: true, reset: t + HOUR };
  };
}

/** In-memory feedback limit for local development and tests. */
export function memoryFeedbackLimit(now: () => number = Date.now): FeedbackLimit {
  const hit = memoryWindow(now);
  return { perIp: async (ip) => hit(ip, FEEDBACK_PER_HOUR) };
}

/** In-memory limit on questions for local development and tests. */
export function memoryQuestionLimit(now: () => number = Date.now): FeedbackLimit {
  const hit = memoryWindow(now);
  return { perIp: async (ip) => hit(ip, QUESTIONS_PER_HOUR) };
}

/**
 * In-memory limits for local development and tests. Never used in
 * production: the route fails closed there when Upstash is missing.
 */
export function memoryLimits(now: () => number = Date.now): PrayerLimits {
  const window = memoryWindow(now);
  const hit = (key: string) => window(key, prayersPerHour());
  let day = "";
  let count = 0;
  return {
    perClient: async (k) => hit(`c:${k}`),
    perIp: async (k) => hit(`i:${k}`),
    daily: async () => {
      const today = utcDay(new Date(now()));
      if (today !== day) {
        day = today;
        count = 0;
      }
      count += 1;
      const cap = dailyCap();
      return { allowed: count <= cap, crossed: count === cap + 1, count };
    },
  };
}
