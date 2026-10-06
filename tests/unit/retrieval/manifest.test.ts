// @vitest-environment node
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ManifestError, ingestable, parseManifest, referenceOnly, sourceForPath } from "@/lib/retrieval/manifest";

const bible = {
  slug: "web-bible",
  title: "World English Bible",
  licence: "public-domain",
  isScripture: true,
  format: "verses",
  path: "web-bible",
};
const keller = {
  slug: "keller-reason-for-god",
  title: "The Reason for God",
  author: "Timothy Keller",
  licence: "reference-only",
  year: 2008,
};

describe("parseManifest", () => {
  it("fills in the optional fields", () => {
    const manifest = parseManifest({ sources: [bible] });
    expect(manifest.sources[0]).toMatchObject({
      author: null,
      quoteMaxWords: null,
      targetTokens: null,
      isScripture: true,
    });
  });

  it("refuses an in-copyright source that names a file", () => {
    expect(() => parseManifest({ sources: [{ ...keller, path: "keller/reason.epub" }] })).toThrow(
      /never ingested/,
    );
  });

  it("refuses a scripture source that is not public domain", () => {
    expect(() => parseManifest({ sources: [{ ...bible, licence: "licensed" }] })).toThrow(
      /only reads public-domain scripture/,
    );
  });

  it("refuses a quotable source with nothing to ingest", () => {
    expect(() => parseManifest({ sources: [{ slug: "x", title: "X", licence: "own" }] })).toThrow(
      /has no path/,
    );
  });

  it("refuses duplicate slugs and unknown keys", () => {
    expect(() => parseManifest({ sources: [bible, bible] })).toThrow(/duplicate slug/);
    expect(() => parseManifest({ sources: [{ ...bible, licence_tier: "public-domain" }] })).toThrow(
      ManifestError,
    );
  });

  it("refuses a slug that is not kebab-case", () => {
    expect(() => parseManifest({ sources: [{ ...bible, slug: "WEB Bible" }] })).toThrow(/kebab-case/);
  });
});

describe("ingestable / referenceOnly", () => {
  it("splits the corpus from the pointer list", () => {
    const manifest = parseManifest({ sources: [bible, keller] });
    expect(ingestable(manifest).map((s) => s.slug)).toEqual(["web-bible"]);
    expect(referenceOnly(manifest).map((s) => s.slug)).toEqual(["keller-reason-for-god"]);
  });
});

describe("sourceForPath", () => {
  const manifest = parseManifest({ sources: [bible, keller] });
  const root = path.resolve("/tmp/myfaithexperience");

  it("matches a file inside a source's directory", () => {
    expect(sourceForPath(manifest, "sources/web-bible/php.txt", root)?.slug).toBe("web-bible");
    expect(sourceForPath(manifest, "sources/web-bible", root)?.slug).toBe("web-bible");
  });

  it("is null for anything the manifest does not claim", () => {
    expect(sourceForPath(manifest, "sources/some-book-i-downloaded.epub", root)).toBeNull();
  });
});
