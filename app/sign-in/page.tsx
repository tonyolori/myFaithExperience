import type { Metadata } from "next";
import { Suspense } from "react";
import SignInView from "@/components/auth/SignInView";

export const metadata: Metadata = {
  title: "Sign in",
  description:
    "Save your journey across devices with a magic link or Google. Nothing is lost by not signing in.",
  alternates: { canonical: "/sign-in" },
  robots: { index: false, follow: true },
};

export default function SignInPage() {
  return (
    <Suspense>
      <SignInView />
    </Suspense>
  );
}
