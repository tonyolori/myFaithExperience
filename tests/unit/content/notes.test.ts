// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { NoteError, clearNotesCache, getNotes, noteAsText, noteByline } from "@/lib/content/notes";

const temporary: string[] = [];
function notesDir(files: Record<string, string>): string {
  // Notes in <root>/notes, so a test's collections can sit beside them.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "myfaithexperience-notes-"));
  temporary.push(root);
  const dir = path.join(root, "notes");
  fs.mkdirSync(dir);
  for (const [name, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), body);
  }
  return dir;
}
afterEach(() => {
  clearNotesCache();
  while (temporary.length) fs.rmSync(temporary.pop()!, { recursive: true, force: true });
});

const note = (front: string, body = "Body.") => `---\n${front}\n---\n\n${body}\n`;

describe("getNotes", () => {
  it("reads notes newest first and skips templates", () => {
    const dir = notesDir({
      "older.md": note("title: Older\ndate: 2026-01-04"),
      "newer.md": note("title: Newer\ndate: 2026-02-01\npreacher: Pastor Ade\nscripture:\n  - Psalm 23"),
      "_template.md": note("title: The title of the sermon"),
    });
    const notes = getNotes(dir);
    expect(notes.map((n) => n.slug)).toEqual(["newer", "older"]);
    expect(notes[0]).toMatchObject({ title: "Newer", kind: "sermon", keywords: [], date: "2026-02-01", preacher: "Pastor Ade", scripture: ["Psalm 23"] });
    expect(notes[0].download).toEqual({ path: null, filename: "newer.txt", contentType: "text/plain; charset=utf-8" });
  });

  it("reads a manual's kind and keywords, and refuses a keyword it could not match", () => {
    const dir = notesDir({ "salaam.md": note("title: Salaam\nkind: manual\nkeywords:\n  - islam*\n  - five pillars") });
    expect(getNotes(dir)[0]).toMatchObject({ kind: "manual", keywords: ["islam*", "five pillars"] });
    clearNotesCache();
    expect(() => getNotes(notesDir({ "a.md": note("title: A\nkeywords:\n  - Qur'an") }))).toThrow(/lower-case/);
  });

  it("joins a collection that exists, and refuses one that doesn't", () => {
    const dir = notesDir({
      "salaam.md": note("title: Salaam\nkind: manual\ncollection: celebration-church\nministry: Finding Salaam"),
      "../collections/celebration-church.md": note("title: Celebration Church International"),
    });
    expect(getNotes(dir)[0]).toMatchObject({ collection: "celebration-church", ministry: "Finding Salaam" });
    clearNotesCache();
    expect(() => getNotes(notesDir({ "a.md": note("title: A\ncollection: nowhere") }))).toThrow(
      /no content\/collections\/nowhere\.md/,
    );
  });

  it("offers an attached original for download", () => {
    const dir = notesDir({
      "faith.md": note("title: Faith\nfile: faith.pdf"),
      "files/faith.pdf": "%PDF-1.4",
    });
    expect(getNotes(dir)[0].download).toEqual({
      path: path.join(dir, "files", "faith.pdf"),
      filename: "faith.pdf",
      contentType: "application/pdf",
    });
  });

  it("refuses an original that is missing, outside files/, or an odd type", () => {
    expect(() => getNotes(notesDir({ "a.md": note("title: A\nfile: gone.pdf") }))).toThrow(/does not exist/);
    expect(() => getNotes(notesDir({ "a.md": note("title: A\nfile: ../a.md") }))).toThrow(/inside content\/notes\/files/);
    expect(() =>
      getNotes(notesDir({ "a.md": note("title: A\nfile: a.exe"), "files/a.exe": "x" })),
    ).toThrow(/not a type the site offers/);
  });

  it("needs a title, and a unique one, because citations find notes by title", () => {
    expect(() => getNotes(notesDir({ "a.md": note("preacher: Someone") }))).toThrow(NoteError);
    expect(() =>
      getNotes(notesDir({ "a.md": note("title: Same"), "b.md": note("title: Same") })),
    ).toThrow(/share the title "Same"/);
  });

  it("is empty, not an error, when there are no notes yet", () => {
    expect(getNotes(path.join(os.tmpdir(), "no-such-notes-dir"))).toEqual([]);
  });
});

describe("noteAsText", () => {
  it("puts the title, byline and scripture above the note, and says where it came from", () => {
    const dir = notesDir({
      "rest.md": note("title: Rest\npreacher: Pastor Ade\ndate: 2026-09-28\nscripture:\n  - Matthew 11:28-30", "## Key truths\n\n1. Come."),
    });
    const [rest] = getNotes(dir);
    expect(noteByline(rest)).toBe("Pastor Ade · 28 September 2026");
    expect(noteAsText(rest, "https://example.org")).toBe(
      "Rest\nPastor Ade · 28 September 2026\nScripture: Matthew 11:28-30\n\n## Key truths\n\n1. Come.\n\nFrom Faith Experience: https://example.org/notes/rest\n",
    );
  });
});
