import type { Metadata } from "next";
import AssessmentFlow from "@/components/assessment/AssessmentFlow";

export const metadata: Metadata = {
  title: "Assessment in progress",
  robots: { index: false, follow: false },
};

export default function AssessmentStartPage() {
  return <AssessmentFlow />;
}
