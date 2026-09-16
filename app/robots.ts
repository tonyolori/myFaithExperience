import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo/jsonld";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/assessment/start",
        "/assessment/results",
        "/journey",
        "/design",
      ],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
