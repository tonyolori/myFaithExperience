import type { Metadata } from "next";
import Link from "next/link";
import { IconMessageCircleQuestion } from "@tabler/icons-react";
import SiteNav from "@/components/SiteNav";
import SiteFooter from "@/components/SiteFooter";

export const metadata: Metadata = {
  title: "Ask a question",
  description:
    "Ask the questions you'd hesitate to raise out loud. Answers grounded in Scripture — coming soon.",
  alternates: { canonical: "/ask" },
};

export default function AskPage() {
  return (
    <>
      <SiteNav active="/ask" />
      <section className="bg-linen px-page py-[clamp(72px,10vw,128px)]">
        <div className="mx-auto max-w-[640px] rounded-xl hairline border-parchment bg-lavender p-[clamp(28px,4vw,48px)] text-center">
          <IconMessageCircleQuestion
            size={28}
            className="mx-auto text-lavender-ink"
            aria-hidden
          />
          <h1 className="mt-4 font-serif text-[clamp(28px,4vw,40px)] leading-tight font-normal text-walnut">
            Ask a question
          </h1>
          <p className="mx-auto mt-4 max-w-[30em] text-[17px] leading-relaxed text-lavender-ink">
            Anything you&rsquo;ve been carrying — the questions you&rsquo;d
            hesitate to raise out loud, with answers grounded in Scripture.
            This part of Faith Experience is still being written.
          </p>
          <p className="mt-6 text-[15px] text-warmgray">
            Content is coming. In the meantime,{" "}
            <Link href="/prayers" className="text-lavender-ink">
              find a prayer for where you are
            </Link>
            .
          </p>
        </div>
      </section>
      <SiteFooter />
    </>
  );
}
