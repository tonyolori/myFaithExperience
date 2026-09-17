"use client";

import { useEffect } from "react";
import { initAuth } from "@/lib/auth/session";

/** Subscribes to the session and starts sync when signed in. Renders nothing. */
export default function SyncBootstrap() {
  useEffect(() => initAuth(), []);
  return null;
}
