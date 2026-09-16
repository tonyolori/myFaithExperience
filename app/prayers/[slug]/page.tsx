import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { IconArrowNarrowLeft } from "@tabler/icons-react";
import SiteNav from "@/components/SiteNav";
import SiteFooter from "@/components/SiteFooter";
import JsonLd from "@/components/JsonLd";
import ActivityPing from "@/components/ActivityPing";
import SaveButton from "@/components/prayers/SaveButton";
import PrayerCard from "@/components/prayers/PrayerCard";
import { getPrayer, getPrayers } from "@/lib/content/prayers";
import { topicName } from "@/lib/content/topics";
import { articleJsonLd, breadcrumbJsonLd } from "@/lib/seo/jsonld";
import { ACCENTS, accentAt } from "@/lib/ui/accents";

interface Props {
  params: Promise<{ slug: string }>;
}

export function generateStaticParams() {
  return getPrayers().map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const prayer = getPrayer(slug);
  if (!prayer) return {};
  return {
    title: prayer.title,
    description: `${prayer.excerpt} — a prayer grounded in ${prayer.reference}.`,
    alternates: { canonical: `/prayers/${prayer.slug}` },
    openGraph: {
      title: prayer.title,
      description: prayer.excerpt,
      url: `/prayers/${prayer.slug}`,
      type: "article",
    },
    twitter: {
      card: "summary",
      title: prayer.title,
      description: prayer.excerpt,
    },
  };
}

export default async function PrayerDetailPage({ params }: Props) {
  const { slug } = await params;
  const prayer = getPrayer(slug);
  if (!prayer) notFound();

  const topic = prayer.topics[0] ?? "";
  const accent = ACCENTS.sage;
  const related = getPrayers()
    .filter((p) => p.slug !== prayer.slug)
    .slice(0, 3);

  return (
    <>
      <JsonLd
        data={[
          articleJsonLd({
            title: prayer.title,
            description: prayer.excerpt,
            path: `/prayers/${prayer.slug}`,
          }),
          breadcrumbJsonLd([
            { name: "Home", path: "/" },
            { name: "Prayers", path: "/prayers" },
            { name: prayer.title, path: `/prayers/${prayer.slug}` },
          ]),
        ]}
      />
      <ActivityPing />
      <SiteNav active="/prayers" />

      <section className="bg-linen px-page py-[clamp(48px,7vw,88px)]">
        <div className="mx-auto max-w-[760px]">
          <Link
            href="/prayers"
            className="mb-6 inline-flex items-center gap-2 text-[15px] text-warmgray hover:text-walnut"
          >
            <IconArrowNarrowLeft size={17} aria-hidden />
            All prayers
          </Link>
          <article
            className={`rounded-xl hairline border-parchment ${accent.bg} p-[clamp(28px,4vw,48px)]`}
          >
            <Link
              href={`/prayers/topic/${topic}`}
              className={`inline-block rounded-xl bg-white px-[13px] py-1.5 text-sm ${accent.ink}`}
            >
              {topicName(topic)}
            </Link>
            <h1 className="mt-4 font-serif text-[clamp(28px,4vw,42px)] leading-[1.2] font-normal text-walnut">
              {prayer.title}
            </h1>
            <p className="mt-6 font-serif text-[clamp(19px,2.4vw,23px)] italic leading-[1.65] text-walnut">
              {prayer.body}
            </p>
            <p className="mt-6 text-[15px] text-amber-ink">
              {prayer.reference}
            </p>
            <div className="mt-7 hairline-t border-parchment pt-6">
              <SaveButton slug={prayer.slug} accent="sage" />
            </div>
          </article>
          <p className="mt-6 text-center text-[15px] text-warmgray">
            Saved prayers live on this device — no account needed.
          </p>
        </div>
      </section>

      <section className="px-page py-[clamp(56px,8vw,96px)]">
        <div className="mx-auto max-w-[1080px]">
          <h2 className="mb-6 font-serif text-[clamp(24px,3.2vw,32px)] font-normal">
            More prayers.
          </h2>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-6">
            {related.map((p, i) => (
              <PrayerCard
                key={p.slug}
                prayer={{
                  slug: p.slug,
                  title: p.title,
                  topics: p.topics,
                  reference: p.reference,
                  excerpt: p.excerpt,
                }}
                accent={accentAt(i)}
              />
            ))}
          </div>
        </div>
      </section>

      <SiteFooter />
    </>
  );
}
