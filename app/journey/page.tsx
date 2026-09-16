import type { Metadata } from "next";
import JourneyView, { type BookPick } from "@/components/journey/JourneyView";
import books from "@/content/books.json";
import { getPrayers } from "@/lib/content/prayers";

export const metadata: Metadata = {
  title: "My journey",
  robots: { index: false, follow: false },
};

export default function JourneyPage() {
  const prayers = getPrayers().map(
    ({ slug, title, topics, reference, excerpt }) => ({
      slug,
      title,
      topics,
      reference,
      excerpt,
    }),
  );
  return <JourneyView prayers={prayers} picks={books as BookPick[]} />;
}
