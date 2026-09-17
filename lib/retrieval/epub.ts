import { inflateRawSync } from "node:zlib";

/**
 * Reading EPUBs, without a dependency.
 *
 * An EPUB is a ZIP of XHTML. Both halves are small enough to do here, and a
 * library for it would be a permanent dependency in the website's
 * package.json for the sake of a batch job that runs a few times a year.
 *
 * Only what EPUBs actually contain is supported: stored and deflated
 * entries. Anything else — ZIP64, encryption, other compression methods —
 * raises rather than returning half a book, because half a book ingested
 * quietly is a corpus with a hole in it.
 */

export class EpubError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EpubError";
  }
}

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const ZIP64_MARKER = 0xffffffff;

interface ZipEntry {
  name: string;
  compression: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

function findEndOfCentralDirectory(buffer: Buffer): number {
  // The record is 22 bytes plus a comment of up to 64 KiB, so scan back.
  const earliest = Math.max(0, buffer.length - 22 - 0xffff);
  for (let i = buffer.length - 22; i >= earliest; i--) {
    if (buffer.readUInt32LE(i) === EOCD_SIGNATURE) return i;
  }
  throw new EpubError("Not a ZIP archive: no end-of-central-directory record.");
}

/** Every entry in the archive, by name. */
export function readZip(buffer: Buffer): Map<string, ZipEntry> {
  const eocd = findEndOfCentralDirectory(buffer);
  const entryCount = buffer.readUInt16LE(eocd + 10);
  const directoryOffset = buffer.readUInt32LE(eocd + 16);
  if (directoryOffset === ZIP64_MARKER || entryCount === 0xffff) {
    throw new EpubError("ZIP64 archives are not supported. Re-export the book as a standard EPUB.");
  }

  const entries = new Map<string, ZipEntry>();
  let offset = directoryOffset;
  for (let i = 0; i < entryCount; i++) {
    if (buffer.readUInt32LE(offset) !== CENTRAL_SIGNATURE) {
      throw new EpubError(`Damaged central directory at entry ${i + 1} of ${entryCount}.`);
    }
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const name = buffer.toString("utf8", offset + 46, offset + 46 + nameLength);
    entries.set(name, {
      name,
      compression: buffer.readUInt16LE(offset + 10),
      compressedSize: buffer.readUInt32LE(offset + 20),
      uncompressedSize: buffer.readUInt32LE(offset + 24),
      localHeaderOffset: buffer.readUInt32LE(offset + 42),
    });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

export function readEntry(buffer: Buffer, entry: ZipEntry): Buffer {
  const header = entry.localHeaderOffset;
  if (buffer.readUInt32LE(header) !== LOCAL_SIGNATURE) {
    throw new EpubError(`Damaged local header for ${entry.name}.`);
  }
  const nameLength = buffer.readUInt16LE(header + 26);
  const extraLength = buffer.readUInt16LE(header + 28);
  const start = header + 30 + nameLength + extraLength;
  const data = buffer.subarray(start, start + entry.compressedSize);
  if (entry.compression === 0) return Buffer.from(data);
  if (entry.compression === 8) return inflateRawSync(data);
  throw new EpubError(`${entry.name} uses compression method ${entry.compression}, which is not supported.`);
}

function text(buffer: Buffer, entries: Map<string, ZipEntry>, name: string): string {
  const entry = entries.get(name);
  if (!entry) throw new EpubError(`The EPUB has no ${name}.`);
  return readEntry(buffer, entry).toString("utf8");
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ensp: " ", emsp: " ",
  mdash: "—", ndash: "–", hellip: "…", lsquo: "‘", rsquo: "’",
  ldquo: "“", rdquo: "”", copy: "©", deg: "°", eacute: "é",
};

export function decodeEntities(input: string): string {
  return input.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, body: string) => {
    if (body.startsWith("#")) {
      const code = body[1]?.toLowerCase() === "x" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? match;
  });
}

/**
 * XHTML to the markdown-ish plain text the chunker reads. Headings become
 * `#` and `###` so that a book's own chapter structure survives into
 * `chunks.chapter`, which is what the citations are built from.
 */
export function xhtmlToText(xhtml: string): string {
  return decodeEntities(
    xhtml
      .replace(/<\?[\s\S]*?\?>/g, "")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, "")
      .replace(/<h[12]\b[^>]*>([\s\S]*?)<\/h[12]>/gi, (_, body: string) => `\n\n# ${inline(body)}\n\n`)
      .replace(/<h[3-6]\b[^>]*>([\s\S]*?)<\/h[3-6]>/gi, (_, body: string) => `\n\n### ${inline(body)}\n\n`)
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|blockquote|section|tr)>/gi, "\n\n")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function inline(body: string): string {
  return decodeEntities(body.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
}

/** Resolves an href against the directory its manifest lives in. */
function resolveHref(base: string, href: string): string {
  const parts = base.split("/").slice(0, -1);
  for (const part of decodeURIComponent(href.split("#")[0]).split("/")) {
    if (part === "." || part === "") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return parts.join("/");
}

export interface EpubDocument {
  title: string | null;
  /** Spine order: the order a reader would turn the pages. */
  text: string;
  files: string[];
}

/**
 * The reading text of an EPUB, in spine order. The spine is followed rather
 * than the file names because ZIP order and file names say nothing about how
 * a book reads, and chunk ordinals have to be the book's own order.
 */
export function readEpub(buffer: Buffer): EpubDocument {
  const entries = readZip(buffer);
  const container = text(buffer, entries, "META-INF/container.xml");
  const rootPath = /full-path="([^"]+)"/i.exec(container)?.[1];
  if (!rootPath) throw new EpubError("The EPUB's container.xml names no package document.");

  const opf = text(buffer, entries, rootPath);
  const hrefById = new Map<string, string>();
  for (const item of opf.matchAll(/<item\b[^>]*>/gi)) {
    const tag = item[0];
    const id = /\bid="([^"]+)"/i.exec(tag)?.[1];
    const href = /\bhref="([^"]+)"/i.exec(tag)?.[1];
    const type = /\bmedia-type="([^"]+)"/i.exec(tag)?.[1] ?? "";
    if (!id || !href) continue;
    if (!/xhtml|html/i.test(type)) continue;
    hrefById.set(id, resolveHref(rootPath, href));
  }

  const spine = [...opf.matchAll(/<itemref\b[^>]*\bidref="([^"]+)"[^>]*>/gi)].map((m) => m[1]);
  const files = spine.map((id) => hrefById.get(id)).filter((href): href is string => Boolean(href));
  if (!files.length) throw new EpubError("The EPUB's spine lists no readable documents.");

  const body = files
    .map((file) => {
      const entry = entries.get(file);
      if (!entry) return "";
      return xhtmlToText(readEntry(buffer, entry).toString("utf8"));
    })
    .filter(Boolean)
    .join("\n\n");

  const title = /<dc:title[^>]*>([\s\S]*?)<\/dc:title>/i.exec(opf)?.[1];
  return { title: title ? inline(title) : null, text: body, files };
}
