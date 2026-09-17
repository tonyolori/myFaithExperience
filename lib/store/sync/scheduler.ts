"use client";

import { onOutboxChange } from "../db";
import { KV, kvGet } from "../kv";
import { flushOutbox, pullAll } from "../sync";

const INTERVAL_MS = 60_000;
const PULL_STALE_MS = 5 * 60_000;
const BACKOFF_BASE_MS = 2_000;
const BACKOFF_MAX_MS = 5 * 60_000;
const DEBOUNCE_MS = 750;

let started = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let interval: ReturnType<typeof setInterval> | null = null;
let failures = 0;
let cleanups: (() => void)[] = [];

function schedule(delay: number) {
  if (!started) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void run(), delay);
}

async function run() {
  if (!started) return;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  try {
    await flushOutbox();
    const last = Number((await kvGet(KV.lastPullAt)) ?? 0);
    if (Date.now() - last > PULL_STALE_MS) await pullAll();
    failures = 0;
  } catch {
    // Silent to the user. Exponential backoff, capped.
    failures += 1;
    schedule(Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** (failures - 1)));
  }
}

/**
 * Keep the outbox flowing: on every local write (debounced), when the
 * browser comes back online, when the tab becomes visible, and on an
 * interval. Safe to call repeatedly.
 */
export function startSync(): void {
  if (started) return;
  started = true;
  failures = 0;

  cleanups.push(onOutboxChange(() => schedule(DEBOUNCE_MS)));
  if (typeof window !== "undefined") {
    const online = () => schedule(0);
    window.addEventListener("online", online);
    cleanups.push(() => window.removeEventListener("online", online));
  }
  if (typeof document !== "undefined") {
    const visible = () => {
      if (document.visibilityState === "visible") schedule(0);
    };
    document.addEventListener("visibilitychange", visible);
    cleanups.push(() => document.removeEventListener("visibilitychange", visible));
  }
  interval = setInterval(() => schedule(0), INTERVAL_MS);
  schedule(0);
}

export function stopSync(): void {
  started = false;
  if (timer) clearTimeout(timer);
  if (interval) clearInterval(interval);
  timer = null;
  interval = null;
  for (const c of cleanups) c();
  cleanups = [];
}

/** Ask for a flush soon (e.g. after granting consent). */
export function requestSync(): void {
  schedule(0);
}
