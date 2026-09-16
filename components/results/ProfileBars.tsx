import type { Level } from "@/lib/assessment/types";
import { ACCENTS, accentForScore, type Accent } from "@/lib/ui/accents";

/** Bars are filled with the accent ink colour, per the sample card. */
const BAR_FILL: Record<Accent, string> = {
  sage: "bg-sage-ink",
  lavender: "bg-lavender-ink",
  sand: "bg-sand-ink",
  amber: "bg-amber-ink",
};

export interface ProfileRow {
  label: string;
  /** 0–100 */
  score: number;
  level: Level;
}

/**
 * The five area bars with level pills, shared by the results page, the
 * sample card on /assessment and the profile card on /journey.
 */
export default function ProfileBars({
  rows,
  trackClass = "bg-linen",
}: {
  rows: ProfileRow[];
  /** Bar track colour differs on tinted cards (white) vs white cards (linen). */
  trackClass?: string;
}) {
  return (
    <div className="flex flex-col">
      {rows.map((row) => {
        const accent = ACCENTS[accentForScore(row.score)];
        return (
          <div
            key={row.label}
            className="grid grid-cols-[minmax(0,1.1fr)_minmax(0,1.4fr)_auto] items-center gap-[18px] hairline-b border-parchment py-[18px] max-sm:grid-cols-1 max-sm:gap-2"
          >
            <span className="text-base text-walnut">{row.label}</span>
            <span
              className={`block h-2 overflow-hidden rounded-xl ${trackClass}`}
              role="meter"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(row.score)}
              aria-label={`${row.label}: ${row.level}`}
            >
              <span
                className={`block h-full rounded-xl ${BAR_FILL[accentForScore(row.score)]}`}
                style={{ width: `${Math.round(row.score)}%` }}
              />
            </span>
            <span
              className={`justify-self-start whitespace-nowrap rounded-xl px-3.5 py-1.5 text-[15px] ${accent.bg} ${accent.ink}`}
            >
              {row.level}
            </span>
          </div>
        );
      })}
    </div>
  );
}
