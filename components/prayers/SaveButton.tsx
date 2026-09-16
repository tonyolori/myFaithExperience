"use client";

import { useEffect, useState } from "react";
import { IconBookmark, IconBookmarkFilled } from "@tabler/icons-react";
import { db } from "@/lib/store/db";
import * as bookmarks from "@/lib/store/bookmarks";
import { ACCENTS, type Accent } from "@/lib/ui/accents";

/** Instant, account-free bookmark toggle for a prayer. */
export default function SaveButton({
  slug,
  accent,
}: {
  slug: string;
  accent: Accent;
}) {
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    db.bookmarks
      .get(slug)
      .then((row) => {
        if (!cancelled) setSaved(Boolean(row));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const onToggle = () => {
    setSaved((s) => !s); // optimistic
    void bookmarks.toggle(slug).then(setSaved);
  };

  const ink = ACCENTS[accent].ink;
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={saved}
      title="Save this prayer"
      className={`flex cursor-pointer items-center gap-2 rounded-xl hairline border-parchment bg-white px-3.5 py-2 text-sm ${
        saved ? ink : "text-warmgray hover:text-walnut"
      }`}
    >
      {saved ? (
        <IconBookmarkFilled size={17} aria-hidden />
      ) : (
        <IconBookmark size={17} aria-hidden />
      )}
      {saved ? "Saved" : "Save"}
    </button>
  );
}
