"use client";

import { useEffect } from "react";

/** Creates the anonymous guest id in IndexedDB on first visit. */
export default function GuestInit() {
  useEffect(() => {
    // Lazy import keeps Dexie out of the critical bundle for static pages.
    void import("@/lib/store/guest").then(({ getGuestId }) => getGuestId());
  }, []);
  return null;
}
