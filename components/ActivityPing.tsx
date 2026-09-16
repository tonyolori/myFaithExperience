"use client";

import { useEffect } from "react";
import { markToday } from "@/lib/store/activity";

/** Records today as an activity day when a meaningful page is opened. */
export default function ActivityPing() {
  useEffect(() => {
    void markToday();
  }, []);
  return null;
}
