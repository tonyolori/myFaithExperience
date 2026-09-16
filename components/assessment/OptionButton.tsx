"use client";

import { IconCheck } from "@tabler/icons-react";
import type { QuestionType } from "@/lib/assessment/types";

const LETTERS = ["A", "B", "C", "D", "E"];

/** One answer option: radio dot (scale), lettered circle (statement) or checkbox (multi). */
export default function OptionButton({
  type,
  label,
  index,
  selected,
  onClick,
}: {
  type: QuestionType;
  label: string;
  index: number;
  selected: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={`flex w-full cursor-pointer items-center gap-[15px] rounded-xl hairline px-5 py-[17px] text-left text-base leading-normal text-walnut transition-colors duration-150 hover:border-sand-ink ${
        selected ? "border-amber-ink bg-amber" : "border-parchment bg-white"
      }`}
    >
      {type === "statement" && (
        <span
          className={`flex h-7 w-7 flex-none items-center justify-center rounded-full hairline text-sm ${
            selected
              ? "border-amber-ink bg-primary text-white"
              : "border-parchment bg-sand text-sand-ink"
          }`}
        >
          {LETTERS[index]}
        </span>
      )}
      {type === "scale" && (
        <span
          className={`flex h-[22px] w-[22px] flex-none items-center justify-center rounded-full hairline ${
            selected ? "border-amber-ink bg-primary" : "border-parchment bg-white"
          }`}
        >
          <span
            className={`block h-2 w-2 rounded-full ${
              selected ? "bg-white" : "bg-transparent"
            }`}
          />
        </span>
      )}
      {type === "multi" && (
        <span
          className={`flex h-[22px] w-[22px] flex-none items-center justify-center rounded-md hairline text-sm ${
            selected
              ? "border-amber-ink bg-primary text-white"
              : "border-parchment bg-white"
          }`}
        >
          {selected && <IconCheck size={14} aria-hidden />}
        </span>
      )}
      <span className="min-w-0 flex-1">{label}</span>
    </button>
  );
}
