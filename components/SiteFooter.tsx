import Link from "next/link";
import { IconLeaf } from "@tabler/icons-react";

export default function SiteFooter() {
  return (
    <footer className="flex flex-wrap items-center gap-7 hairline-t border-parchment bg-white px-page py-9">
      <span className="flex items-center gap-2 font-serif text-xl text-walnut">
        <IconLeaf size={17} className="text-sage-ink" aria-hidden />
        Faith Experience
      </span>
      <div className="flex flex-1 flex-wrap justify-center gap-6 text-[15px]">
        <Link href="/assessment" className="text-warmgray hover:text-walnut">
          Assessment
        </Link>
        <Link href="/prayers" className="text-warmgray hover:text-walnut">
          Prayers
        </Link>
        <Link href="/ask" className="text-warmgray hover:text-walnut">
          Ask
        </Link>
        <Link href="/learn" className="text-warmgray hover:text-walnut">
          Learn
        </Link>
        <Link href="/resources" className="text-warmgray hover:text-walnut">
          Resources
        </Link>
        <Link href="/journey" className="text-warmgray hover:text-walnut">
          My journey
        </Link>
        <Link href="/feedback" className="text-warmgray hover:text-walnut">
          Send feedback
        </Link>
      </div>
      <span className="text-[15px] text-warmgray">
        Grow where you&rsquo;re planted.
      </span>
    </footer>
  );
}
