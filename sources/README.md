# sources/

The corpus lives here, and **only what `manifest.json` describes gets in**.

The texts themselves are not in git: they are large, and some of them are
licensed to us rather than to whoever clones this repository. `.gitignore`
keeps everything in this folder out except this file and `manifest.json`.

## Rebuilding it

    npm run corpus:fetch       # downloads every source with a `fetch` block
    npm run ingest -- --all    # chunk, embed, store

`corpus:fetch` checks each file's own rights statement against the licence in
the manifest and refuses a mismatch. See docs/retrieval.md for why.

## Adding a source

1. Work out the licence tier first, not last. `public-domain`, `licensed` and
   `own` can be indexed and quoted; `reference-only` is an in-copyright book
   that is never ingested and exists here only as a title to point at.
   Translations have their own copyright even when the original is ancient —
   see the `notes` on Augustine and à Kempis.
2. Add an entry to `manifest.json`.
3. Put the text at the `path` the entry names, relative to this folder.
   Plain text, Markdown and EPUB are read; anything else is ignored.
4. `npm run ingest -- --dry-run sources/<path>` to see how it chunks.
5. `npm run ingest -- sources/<path>` to embed and store it.

`npm run ingest -- --list` prints what the manifest holds.

## Expected layout

    sources/
      manifest.json
      web-bible/                 verse-per-line plain text
      brother-lawrence-practice/ a .epub or .txt from Project Gutenberg
      augustine-confessions/
      ...

Scripture is verse-per-line text, which is how the public-domain Bibles are
distributed:

    Philippians 4:6 In nothing be anxious, but in everything, by prayer...
    4:7 And the peace of God, which surpasses all understanding...

The book name carries down the file until another one appears, so a
single-book file only has to name it once.

Full documentation, including what to do after changing the embedding model,
is in [docs/retrieval.md](../docs/retrieval.md).
