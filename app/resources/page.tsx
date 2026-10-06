import type { Metadata } from "next";
import Link from "next/link";
import { IconBook2 } from "@tabler/icons-react";
import SiteNav from "@/components/SiteNav";
import SiteFooter from "@/components/SiteFooter";

export const metadata: Metadata = {
  title: "Resources",
  description:
    "Reading plans, book recommendations and gentle suggestions for spiritual habits — coming soon.",
  alternates: { canonical: "/resources" },
};

export default function ResourcesPage() {
  return (
    <>
      <SiteNav />
      <section className="bg-linen px-page py-[clamp(72px,10vw,128px)]">
        <div className="mx-auto max-w-[640px] rounded-xl hairline border-parchment bg-sand p-[clamp(28px,4vw,48px)] text-center">
          <IconBook2 size={28} className="mx-auto text-sand-ink" aria-hidden />
          <h1 className="mt-4 font-serif text-[clamp(28px,4vw,40px)] leading-tight font-normal text-walnut">
            Resources
          </h1>
          <p className="mx-auto mt-4 max-w-[30em] text-[17px] leading-relaxed text-sand-ink">
            Reading plans, book recommendations and gentle suggestions for
            building spiritual habits. This part of Faith Experience is still being
            written.
          </p>
          <p className="mt-6 text-[15px] text-warmgray">
            Content is coming. For now, your{" "}
            <Link href="/journey" className="text-sand-ink">
              journey page
            </Link>{" "}
            keeps track of the books picked for you.
          </p>
        </div>
      </section>
      <SiteFooter />
    </>
  );
}
