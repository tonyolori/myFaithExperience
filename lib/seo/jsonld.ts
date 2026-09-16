export const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://rooted.example.com";

export function websiteJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "Rooted",
    url: SITE_URL,
    description:
      "A quiet place to tend your faith: a spiritual assessment, prayers grounded in Scripture, and a simple record of your journey.",
  };
}

export function organizationJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "Rooted",
    url: SITE_URL,
    slogan: "Grow where you're planted.",
  };
}

export function articleJsonLd(args: {
  title: string;
  description: string;
  path: string;
}) {
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: args.title,
    description: args.description,
    url: `${SITE_URL}${args.path}`,
    publisher: { "@type": "Organization", name: "Rooted", url: SITE_URL },
  };
}

export function breadcrumbJsonLd(items: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: item.name,
      item: `${SITE_URL}${item.path}`,
    })),
  };
}
