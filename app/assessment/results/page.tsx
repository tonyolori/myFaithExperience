import type { Metadata } from "next";
import ResultsView from "@/components/results/ResultsView";
import { getPrayers } from "@/lib/content/prayers";

export const metadata: Metadata = {
  title: "Your reflection",
  robots: { index: false, follow: false },
};

export default function AssessmentResultsPage() {
  const prayers = getPrayers().map(
    ({ slug, title, topics, reference, excerpt }) => ({
      slug,
      title,
      topics,
      reference,
      excerpt,
    }),
  );
  return <ResultsView prayers={prayers} />;
}
