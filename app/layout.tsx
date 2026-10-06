import type { Metadata } from "next";
import { Karla, Gelasio } from "next/font/google";
import GuestInit from "@/components/GuestInit";
import SyncBootstrap from "@/components/auth/SyncBootstrap";
import "./globals.css";

const karla = Karla({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  style: ["normal", "italic"],
  variable: "--font-karla",
  display: "swap",
});

const gelasio = Gelasio({
  subsets: ["latin"],
  weight: ["400"],
  style: ["normal", "italic"],
  variable: "--font-gelasio",
  display: "swap",
});

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://myfaithexperience.example";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "Faith Experience — grow where you're planted",
    template: "%s · Faith Experience",
  },
  description:
    "A quiet place to tend your faith: a spiritual assessment, prayers grounded in Scripture, and a simple record of your journey.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${karla.variable} ${gelasio.variable}`}>
      <body>
        <GuestInit />
        <SyncBootstrap />
        {children}
      </body>
    </html>
  );
}
