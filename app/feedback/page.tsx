import type { Metadata } from "next";
import { IconMessage } from "@tabler/icons-react";
import SiteNav from "@/components/SiteNav";
import SiteFooter from "@/components/SiteFooter";
import FeedbackForm from "@/components/feedback/FeedbackForm";

export const metadata: Metadata = {
  title: "Send feedback",
  description:
    "Tell us what's helping, what isn't, and what you'd like to see. Faith Experience is shaped by the people who use it.",
  alternates: { canonical: "/feedback" },
};

export default function FeedbackPage() {
  return (
    <>
      <SiteNav />
      <section className="bg-linen px-page py-[clamp(72px,10vw,128px)]">
        <div className="mx-auto max-w-[680px] rounded-xl hairline border-parchment bg-white p-[clamp(28px,4vw,48px)]">
          <IconMessage size={28} className="text-sand-ink" aria-hidden />
          <h1 className="mt-4 font-serif text-[clamp(28px,4vw,40px)] leading-tight font-normal text-walnut">
            Tell us how it&rsquo;s going
          </h1>
          <p className="mt-4 text-[17px] leading-relaxed text-warmgray">
            Faith Experience is new, and we&rsquo;re shaping it with the people
            who use it. Tell us what&rsquo;s helping, what isn&rsquo;t, and
            what you&rsquo;d like to see.
          </p>
          <p className="mt-3 text-[15px] leading-relaxed text-warmgray">
            About a prayer the site wrote for you? Use &ldquo;Was this prayer
            helpful?&rdquo; under the prayer itself, so we know exactly which
            one you mean.
          </p>
          <div className="mt-8">
            <FeedbackForm />
          </div>
        </div>
      </section>
      <SiteFooter />
    </>
  );
}
