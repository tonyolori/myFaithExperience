import Link from "next/link";
import { IconLeaf } from "@tabler/icons-react";

const LINKS = [
  { href: "/", label: "Home" },
  { href: "/assessment", label: "Assessment" },
  { href: "/prayers", label: "Prayers" },
  { href: "/ask", label: "Ask" },
  { href: "/journey", label: "My journey" },
] as const;

export type NavActive = (typeof LINKS)[number]["href"] | null;

export default function SiteNav({
  active = null,
  variant = "default",
  actions,
}: {
  active?: NavActive;
  variant?: "default" | "assessment";
  /** Optional right-side slot (used by the assessment flow). */
  actions?: React.ReactNode;
}) {
  return (
    <nav className="flex flex-wrap items-center gap-8 px-page py-5 hairline border-b border-parchment">
      <Link
        href="/"
        className="flex items-center gap-2 font-serif text-[23px] tracking-tight text-walnut"
      >
        <IconLeaf size={19} className="text-sage-ink" aria-hidden />
        Rooted
      </Link>
      <div className="flex flex-1 flex-wrap justify-center gap-7 text-[15px]">
        {LINKS.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            aria-current={active === l.href ? "page" : undefined}
            className={
              active === l.href
                ? "text-walnut"
                : "text-warmgray hover:text-walnut"
            }
          >
            {l.label}
          </Link>
        ))}
      </div>
      {actions ??
        (variant === "default" ? (
          <div className="flex items-center gap-2.5">
            <Link
              href="/journey"
              className="rounded-xl px-3.5 py-2.5 text-[15px] text-warmgray hover:bg-linen hover:text-walnut"
            >
              Sign in
            </Link>
            <Link
              href="/assessment"
              className="rounded-xl bg-primary px-5 py-[11px] text-[15px] font-medium text-white hover:bg-primary-hover"
            >
              Get started
            </Link>
          </div>
        ) : null)}
    </nav>
  );
}
