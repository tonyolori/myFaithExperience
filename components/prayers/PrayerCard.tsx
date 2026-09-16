import Link from "next/link";
import { IconArrowsDiagonal } from "@tabler/icons-react";
import type { Prayer } from "@/lib/content/prayers";
import { topicName } from "@/lib/content/topics";
import { ACCENTS, type Accent } from "@/lib/ui/accents";
import SaveButton from "./SaveButton";

export default function PrayerCard({
  prayer,
  accent,
}: {
  prayer: Pick<
    Prayer,
    "slug" | "title" | "topics" | "reference" | "excerpt"
  >;
  accent: Accent;
}) {
  const a = ACCENTS[accent];
  return (
    <article
      className={`flex flex-col gap-4 rounded-xl hairline border-parchment ${a.bg} px-[30px] pt-[30px] pb-6`}
    >
      <span
        className={`self-start rounded-xl bg-white px-[13px] py-1.5 text-sm ${a.ink}`}
      >
        {topicName(prayer.topics[0] ?? "")}
      </span>
      <h2 className="font-serif text-[25px] leading-tight font-normal text-walnut">
        {prayer.title}
      </h2>
      <p className="font-serif text-lg italic leading-relaxed text-warmgray">
        {prayer.excerpt}
      </p>
      <p className="text-sm text-amber-ink">{prayer.reference}</p>
      <div className="mt-1 flex items-center gap-2 hairline-t border-parchment pt-[18px]">
        <SaveButton slug={prayer.slug} accent={accent} />
        <Link
          href={`/prayers/${prayer.slug}`}
          title="Read the full prayer"
          className="flex items-center gap-2 rounded-xl hairline border-parchment bg-white px-3.5 py-2 text-sm text-warmgray hover:text-walnut"
        >
          <IconArrowsDiagonal size={17} aria-hidden />
          Read in full
        </Link>
      </div>
    </article>
  );
}
