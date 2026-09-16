"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { IconCheck } from "@tabler/icons-react";
import type { Prayer } from "@/lib/content/prayers";
import { TOPICS } from "@/lib/content/topics";
import { ACCENTS, accentAt } from "@/lib/ui/accents";
import PrayerCard from "./PrayerCard";

type PrayerLite = Pick<
  Prayer,
  "slug" | "title" | "topics" | "reference" | "excerpt"
>;

function topicsFromSearch(search: string): string[] {
  const raw = new URLSearchParams(search).get("topic") ?? "";
  const valid = new Set<string>(TOPICS.map((t) => t.slug));
  return raw.split(",").filter((t) => valid.has(t));
}

/**
 * Topic pills + prayer grid. Server-renders unfiltered (or pre-filtered via
 * `initialTopics` on topic pages) so prayer text is always in the HTML;
 * selection then syncs to `?topic=a,b` for shareable links.
 */
export default function PrayersBrowser({
  prayers,
  initialTopics,
}: {
  prayers: PrayerLite[];
  initialTopics?: string[];
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<string[]>(initialTopics ?? []);
  const pinned = Boolean(initialTopics?.length);

  useEffect(() => {
    if (!pinned) setSelected(topicsFromSearch(window.location.search));
  }, [pinned]);

  const toggle = (slug: string) => {
    const next = selected.includes(slug)
      ? selected.filter((t) => t !== slug)
      : [...selected, slug];
    setSelected(next);
    const query = next.length ? `?topic=${next.join(",")}` : "";
    if (window.location.pathname === "/prayers") {
      window.history.replaceState(null, "", `/prayers${query}`);
    } else {
      // On /prayers/topic/[topic] pages, pills navigate to the main browser.
      router.push(`/prayers${query}`);
    }
  };

  const shown = selected.length
    ? prayers.filter((p) => p.topics.some((t) => selected.includes(t)))
    : prayers;

  return (
    <>
      <section className="px-page pb-[clamp(40px,5vw,56px)]">
        <div className="mx-auto flex max-w-[1080px] gap-2.5 overflow-x-auto px-0.5 pt-1.5 pb-3.5">
          {TOPICS.map((topic, i) => {
            const a = ACCENTS[accentAt(i)];
            const on = selected.includes(topic.slug);
            return (
              <button
                key={topic.slug}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(topic.slug)}
                className={`flex flex-none cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl hairline px-[18px] py-[11px] text-[15px] transition-colors duration-150 ${a.ink} ${
                  on ? `${a.sel} ${a.border}` : `${a.bg} border-parchment`
                }`}
              >
                {on && <IconCheck size={16} aria-hidden />}
                {topic.name}
              </button>
            );
          })}
        </div>
      </section>

      <section className="px-page pb-[clamp(64px,9vw,104px)]">
        <div className="mx-auto grid max-w-[1080px] grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-6">
          {shown.map((p, i) => (
            <PrayerCard key={p.slug} prayer={p} accent={accentAt(i)} />
          ))}
          {shown.length === 0 && (
            <p className="col-span-full py-10 text-center text-[15px] text-warmgray">
              No prayers here yet for that mix of topics — try fewer filters.
            </p>
          )}
        </div>
      </section>
    </>
  );
}
