import type { Metadata } from "next";
import SiteNav from "@/components/SiteNav";
import SiteFooter from "@/components/SiteFooter";
import JsonLd from "@/components/JsonLd";
import PrayersBrowser from "@/components/prayers/PrayersBrowser";
import AskForPrayerBox from "@/components/prayers/AskForPrayerBox";
import { getPrayers } from "@/lib/content/prayers";
import { breadcrumbJsonLd } from "@/lib/seo/jsonld";

export const metadata: Metadata = {
  title: "Prayers for where you are",
  description:
    "Browse written prayers by what you're going through — anxiety, doubt, grief, purpose and more. Every prayer is grounded in Scripture.",
  alternates: { canonical: "/prayers" },
  openGraph: {
    title: "Prayers for where you are",
    description:
      "Browse written prayers by what you're going through. Every prayer is grounded in Scripture.",
    url: "/prayers",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: "Prayers for where you are",
    description:
      "Browse written prayers by what you're going through. Every prayer is grounded in Scripture.",
  },
};

export default function PrayersPage() {
  const prayers = getPrayers().map(
    ({ slug, title, topics, reference, excerpt }) => ({
      slug,
      title,
      topics,
      reference,
      excerpt,
    }),
  );

  return (
    <>
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "Home", path: "/" },
          { name: "Prayers", path: "/prayers" },
        ])}
      />
      <SiteNav active="/prayers" />

      <section className="mx-auto max-w-[760px] px-page pt-[clamp(56px,8vw,100px)] pb-[clamp(36px,5vw,52px)] text-center">
        <h1 className="font-serif text-[clamp(34px,5.2vw,56px)] leading-[1.14] tracking-[-0.02em] font-normal">
          Find a prayer for where you are.
        </h1>
        <p className="mx-auto mt-[22px] max-w-[32em] text-[clamp(17px,2vw,20px)] leading-relaxed text-warmgray">
          Browse by what you&rsquo;re going through. Every prayer is grounded
          in Scripture.
        </p>
      </section>

      <PrayersBrowser prayers={prayers} />

      <section className="bg-sand px-[clamp(24px,6vw,72px)] py-[clamp(72px,10vw,120px)] text-center">
        <blockquote className="mx-auto max-w-[23em] font-serif text-[clamp(25px,4vw,42px)] leading-[1.34] italic text-walnut">
          &ldquo;Cast all your anxiety on him, because he cares for
          you.&rdquo;
        </blockquote>
        <p className="mt-[26px] text-[15px] text-warmgray">1 Peter 5:7</p>
      </section>

      <AskForPrayerBox />

      <SiteFooter />
    </>
  );
}
