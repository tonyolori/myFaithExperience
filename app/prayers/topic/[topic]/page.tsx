import type { Metadata } from "next";
import { notFound } from "next/navigation";
import SiteNav from "@/components/SiteNav";
import SiteFooter from "@/components/SiteFooter";
import JsonLd from "@/components/JsonLd";
import PrayersBrowser from "@/components/prayers/PrayersBrowser";
import AskForPrayerBox from "@/components/prayers/AskForPrayerBox";
import { getPrayers } from "@/lib/content/prayers";
import { TOPICS, isTopicSlug, topicName } from "@/lib/content/topics";
import { breadcrumbJsonLd } from "@/lib/seo/jsonld";

interface Props {
  params: Promise<{ topic: string }>;
}

export function generateStaticParams() {
  return TOPICS.map((t) => ({ topic: t.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { topic } = await params;
  if (!isTopicSlug(topic)) return {};
  const name = topicName(topic);
  return {
    title: `Prayers for ${name.toLowerCase()}`,
    description: `Written prayers for ${name.toLowerCase()}, grounded in Scripture. Free, private, no account needed.`,
    alternates: { canonical: `/prayers/topic/${topic}` },
    openGraph: {
      title: `Prayers for ${name.toLowerCase()}`,
      description: `Written prayers for ${name.toLowerCase()}, grounded in Scripture.`,
      url: `/prayers/topic/${topic}`,
      type: "website",
    },
    twitter: {
      card: "summary",
      title: `Prayers for ${name.toLowerCase()}`,
      description: `Written prayers for ${name.toLowerCase()}, grounded in Scripture.`,
    },
  };
}

export default async function PrayerTopicPage({ params }: Props) {
  const { topic } = await params;
  if (!isTopicSlug(topic)) notFound();
  const name = topicName(topic);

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
          { name, path: `/prayers/topic/${topic}` },
        ])}
      />
      <SiteNav active="/prayers" />

      <section className="mx-auto max-w-[760px] px-page pt-[clamp(56px,8vw,100px)] pb-[clamp(36px,5vw,52px)] text-center">
        <h1 className="font-serif text-[clamp(34px,5.2vw,56px)] leading-[1.14] tracking-[-0.02em] font-normal">
          Prayers for {name.toLowerCase()}.
        </h1>
        <p className="mx-auto mt-[22px] max-w-[32em] text-[clamp(17px,2vw,20px)] leading-relaxed text-warmgray">
          Every prayer is grounded in Scripture. Save any of them to this
          device — no account needed.
        </p>
      </section>

      <PrayersBrowser prayers={prayers} initialTopics={[topic]} />

      <AskForPrayerBox />

      <SiteFooter />
    </>
  );
}
