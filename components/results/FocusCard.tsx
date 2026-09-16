import Link from "next/link";
import {
  IconBook2,
  IconClock,
  IconCross,
  IconHeart,
  IconMessageCircleQuestion,
  type Icon,
} from "@tabler/icons-react";
import type { AreaId } from "@/lib/assessment/types";
import { areaLabel } from "@/lib/assessment/questions";
import { ACCENTS, type Accent } from "@/lib/ui/accents";

const ICONS: Record<string, Icon> = {
  "book-2": IconBook2,
  clock: IconClock,
  cross: IconCross,
  heart: IconHeart,
  "message-circle-question": IconMessageCircleQuestion,
};

export default function FocusCard({
  area,
  accent,
  icon,
  body,
  cta,
  href,
}: {
  area: AreaId;
  accent: Accent;
  icon: string;
  body: string;
  cta: string;
  href: string;
}) {
  const a = ACCENTS[accent];
  const IconCmp = ICONS[icon] ?? IconBook2;
  return (
    <div
      className={`flex flex-col gap-3 rounded-xl hairline border-parchment p-7 ${a.bg}`}
    >
      <IconCmp size={22} className={a.ink} aria-hidden />
      <h3 className="mt-1 font-serif text-[22px] font-normal text-walnut">
        {areaLabel(area)}
      </h3>
      <p className={`text-base leading-relaxed ${a.ink}`}>{body}</p>
      <Link href={href} className={`mt-1 text-[15px] ${a.ink}`}>
        {cta}
      </Link>
    </div>
  );
}
