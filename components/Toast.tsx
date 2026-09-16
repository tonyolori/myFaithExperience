"use client";

import Link from "next/link";
import { useToast } from "@/lib/state/toast";

export default function Toast() {
  const { message, link, dismiss } = useToast();
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-page"
    >
      {message && (
        <div className="pointer-events-auto flex items-center gap-4 rounded-xl hairline border-parchment bg-white px-5 py-3.5 text-[15px] text-walnut shadow-none">
          <span>{message}</span>
          {link && (
            <Link
              href={link.href}
              className="whitespace-nowrap font-medium text-amber-ink"
              onClick={dismiss}
            >
              {link.label}
            </Link>
          )}
          <button
            type="button"
            onClick={dismiss}
            className="cursor-pointer border-none bg-transparent p-0 text-warmgray"
            aria-label="Dismiss"
          >
            ✕
          </button>
        </div>
      )}
    </div>
  );
}
