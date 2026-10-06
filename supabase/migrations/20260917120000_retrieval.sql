-- Faith Experience — the retrieval corpus: `sources` and `chunks`.
--
-- This is not user data. Nothing here belongs to anyone who visits the site:
-- it is the books, scripture and our own writing that answers are drafted
-- from. Two consequences run through the whole file:
--
--   1. RLS denies everything. There are no policies, so `anon` and
--      `authenticated` can read nothing, and the grants PostgREST hands out
--      to new tables are revoked below. The corpus is reachable only by the
--      service role (the local CLIs) and through one narrow SECURITY DEFINER
--      function, `search_scripture()`, which can only ever return
--      public-domain scripture.
--   2. Licence is enforced in the database, not only in the ingest script.
--      `chunks.licence` is denormalised from the source by a trigger (so it
--      cannot drift) and a check constraint makes a `reference-only` chunk
--      unrepresentable. In-copyright books can be listed in `sources` as
--      pointer citations for further reading; they can never have a chunk.
--
-- The embedding column is vector(1024), which is BAAI/bge-m3 and
-- intfloat/multilingual-e5-large. Changing the embedding model to one with a
-- different width means a migration that alters this column, the check on
-- `sources.embed_dim`, and a full re-ingest (`npm run ingest -- --reembed`).
-- See docs/retrieval.md.

create extension if not exists vector with schema extensions;

-- ---------------------------------------------------------------------------
-- Licence tiers
-- ---------------------------------------------------------------------------
-- public-domain  index and quote freely
-- licensed       index and quote within sources.quote_max_words / notes
-- own            our own prayers, questions and plans; quote freely
-- reference-only in-copyright; metadata only, never ingested, never quoted
create type public.licence_tier as enum (
  'public-domain',
  'licensed',
  'own',
  'reference-only'
);

-- ---------------------------------------------------------------------------
-- sources — one row per book, translation or collection in sources/manifest.json
-- ---------------------------------------------------------------------------
create table public.sources (
  id            uuid primary key default gen_random_uuid(),
  slug          text not null unique,
  title         text not null,
  author        text,
  licence       public.licence_tier not null,
  year          int,
  url           text,
  notes         text,
  -- Bible translations. searchScripture() restricts to these rows, so the
  -- live prayer route never reaches the rest of the corpus.
  is_scripture  boolean not null default false,
  -- Quoting limit for the `licensed` tier, copied from the manifest. NULL
  -- means "no explicit limit recorded"; the pipeline then refuses to quote.
  quote_max_words int check (quote_max_words is null or quote_max_words > 0),
  -- Which embedder produced this source's vectors, so a model change is
  -- detectable without re-reading the corpus.
  embed_model   text,
  embed_dim     int,
  ingested_at   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  -- An in-copyright source has metadata and nothing else.
  constraint sources_reference_only_is_never_ingested check (
    licence <> 'reference-only'
    or (embed_model is null and embed_dim is null and ingested_at is null)
  ),
  -- Must match the width of chunks.embedding below. Both change together.
  constraint sources_embed_dim_matches_column check (embed_dim is null or embed_dim = 1024)
);

comment on table public.sources is
  'The corpus manifest, mirrored from sources/manifest.json by `npm run ingest`. Not user data.';
comment on column public.sources.licence is
  'reference-only sources are metadata for pointer citations; they have no chunks and are never quoted.';
comment on column public.sources.embed_model is
  'Embedding model that produced this source''s vectors (EMBED_MODEL at ingest time).';

create trigger sources_touch_updated_at
  before update on public.sources
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- chunks — the retrievable unit
-- ---------------------------------------------------------------------------
create table public.chunks (
  id          uuid primary key default gen_random_uuid(),
  source_id   uuid not null references public.sources (id) on delete cascade,
  -- Position within the source. Chunking is deterministic, so (source_id,
  -- ordinal) is the idempotency key: re-ingesting replaces, never duplicates.
  ordinal     int not null,
  chapter     text,
  section     text,
  -- Scripture metadata. NULL for prose sources. Kept as columns rather than
  -- free text so an explicit reference ("Philippians 4:6-7") resolves with an
  -- index lookup instead of a search.
  book        text,
  chapter_num int,
  verse_start int,
  verse_end   int,
  -- Display citation, built at ingest time: 'Philippians 4:6-7', 'Letter 4'.
  ref         text,
  text        text not null,
  token_count int not null check (token_count >= 0),
  -- sha256 of the exact string handed to the embedder (the heading line plus
  -- the text). Lets a re-ingest keep the embedding of every chunk that did not
  -- change, which is also how a long book resumes after a failure.
  text_sha    text not null,
  embedding   extensions.vector(1024),
  -- The model behind this row's vector; NULL while a chunk is waiting for one.
  embed_model text,
  -- The reference and headings are indexed with the text: a lexical search
  -- for "Philippians" or "Letter 4" should find the passage, and the chunk
  -- text itself carries neither.
  tsv         tsvector generated always as (
                to_tsvector(
                  'english',
                  coalesce(ref, '') || ' ' || coalesce(chapter, '') || ' ' ||
                  coalesce(section, '') || ' ' || "text"
                )
              ) stored,
  -- Denormalised from sources.licence by the trigger below, for query-time
  -- filtering without a join. It cannot drift: the trigger overwrites it.
  licence     public.licence_tier not null,
  created_at  timestamptz not null default now(),
  unique (source_id, ordinal),
  -- The licence guarantee, in the schema. An in-copyright text cannot be
  -- stored here even by a buggy ingest.
  constraint chunks_are_never_reference_only check (licence <> 'reference-only'),
  constraint chunks_verse_range check (
    verse_start is null or verse_end is null or verse_end >= verse_start
  ),
  constraint chunks_embedded_rows_name_their_model check (
    (embedding is null) = (embed_model is null)
  )
);

comment on column public.chunks.licence is
  'Copied from sources.licence by chunks_sync_licence(). Query-time filter; never set by the client.';
comment on column public.chunks.text_sha is
  'sha256 of what was embedded (heading + text). Unchanged chunks keep their embedding across re-ingests.';

-- Keep the denormalised licence honest: it is always the source's licence,
-- whatever the caller passed. Combined with the check constraint above, an
-- attempt to ingest a reference-only source fails at the insert.
create or replace function public.chunks_sync_licence()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  src public.licence_tier;
begin
  select s.licence into src from public.sources s where s.id = new.source_id;
  if src is null then
    raise exception 'chunk references unknown source %', new.source_id;
  end if;
  new.licence := src;
  return new;
end;
$$;

create trigger chunks_sync_licence
  before insert or update of source_id, licence on public.chunks
  for each row execute function public.chunks_sync_licence();

-- A source whose licence changes takes its chunks with it. If a text becomes
-- reference-only — a licence lapses, or a public-domain claim turns out to be
-- wrong — its chunks are deleted rather than left retrievable.
create or replace function public.sources_propagate_licence()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.licence = 'reference-only' then
    delete from public.chunks where source_id = new.id;
    update public.sources
       set embed_model = null, embed_dim = null, ingested_at = null
     where id = new.id;
  else
    update public.chunks set licence = new.licence where source_id = new.id;
  end if;
  return null;
end;
$$;

create trigger sources_propagate_licence
  after update of licence on public.sources
  for each row when (old.licence is distinct from new.licence)
  execute function public.sources_propagate_licence();

-- Indexes: one per retrieval path.
create index chunks_source_id_idx on public.chunks (source_id);
create index chunks_licence_idx   on public.chunks (licence);
create index chunks_tsv_idx       on public.chunks using gin (tsv);
create index chunks_embedding_idx on public.chunks
  using hnsw (embedding extensions.vector_cosine_ops);
-- Explicit scripture references resolve through this, not through search.
create index chunks_scripture_ref_idx on public.chunks (book, chapter_num, verse_start)
  where book is not null;

-- ---------------------------------------------------------------------------
-- Row-Level Security: deny everything, define no policies
-- ---------------------------------------------------------------------------
-- There are deliberately no policies on these tables. RLS with no policy is a
-- closed door for every role that does not bypass it, which is every role the
-- browser can reach. The service role (the ingest, authoring and eval CLIs)
-- bypasses RLS; the site reaches scripture only through search_scripture().
alter table public.sources enable row level security;
alter table public.chunks  enable row level security;

-- PostgREST grants new public tables to anon/authenticated by default
-- (api.auto_expose_new_tables). Take it back: RLS is the guard, but a table
-- the browser cannot even select from is one less thing to get wrong.
revoke all on public.sources from anon, authenticated;
revoke all on public.chunks  from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Retrieval functions
-- ---------------------------------------------------------------------------
-- Both corpus searches run as the invoker (the service role) and are granted
-- to nobody else. Fusion happens in lib/retrieval/search.ts, which is where
-- the reciprocal-rank-fusion constant and the result shape are tested.

-- Vector similarity. `similarity` is 1 - cosine distance, so bigger is closer.
create or replace function public.match_chunks_by_embedding(
  query_embedding extensions.vector(1024),
  match_count     int default 30,
  licences        public.licence_tier[] default null,
  source_ids      uuid[] default null
)
returns table (
  id uuid, source_id uuid, source_slug text, source_title text, source_author text,
  chapter text, section text, ref text, book text, chapter_num int,
  verse_start int, verse_end int, text text, licence public.licence_tier,
  token_count int, similarity double precision
)
language sql
stable
set search_path = ''
as $$
  select c.id, c.source_id, s.slug, s.title, s.author,
         c.chapter, c.section, c.ref, c.book, c.chapter_num,
         c.verse_start, c.verse_end, c.text, c.licence, c.token_count,
         1 - (c.embedding operator(extensions.<=>) query_embedding)
  from public.chunks c
  join public.sources s on s.id = c.source_id
  where c.embedding is not null
    and (licences   is null or c.licence   = any(licences))
    and (source_ids is null or c.source_id = any(source_ids))
  order by c.embedding operator(extensions.<=>) query_embedding
  limit greatest(1, least(coalesce(match_count, 30), 200));
$$;

-- Postgres full-text. websearch_to_tsquery never raises on arbitrary input,
-- which matters because some of this input is derived from what a person typed.
create or replace function public.match_chunks_by_text(
  query_text  text,
  match_count int default 30,
  licences    public.licence_tier[] default null,
  source_ids  uuid[] default null
)
returns table (
  id uuid, source_id uuid, source_slug text, source_title text, source_author text,
  chapter text, section text, ref text, book text, chapter_num int,
  verse_start int, verse_end int, text text, licence public.licence_tier,
  token_count int, rank double precision
)
language sql
stable
set search_path = ''
as $$
  with q as (select websearch_to_tsquery('english', coalesce(query_text, '')) as tsq)
  select c.id, c.source_id, s.slug, s.title, s.author,
         c.chapter, c.section, c.ref, c.book, c.chapter_num,
         c.verse_start, c.verse_end, c.text, c.licence, c.token_count,
         ts_rank_cd(c.tsv, q.tsq)::double precision
  from public.chunks c
  join public.sources s on s.id = c.source_id
  cross join q
  where q.tsq is not null
    and q.tsq <> ''::tsquery
    and c.tsv @@ q.tsq
    and (licences   is null or c.licence   = any(licences))
    and (source_ids is null or c.source_id = any(source_ids))
  order by ts_rank_cd(c.tsv, q.tsq) desc, c.ordinal
  limit greatest(1, least(coalesce(match_count, 30), 200));
$$;

-- The one function the website itself may call.
--
-- SECURITY DEFINER so that POST /api/prayer can look scripture up with the
-- anon key instead of carrying a service-role key into the web app. It is
-- narrow on purpose: public-domain scripture only, no embeddings, no licence
-- parameter, a clamped row count, and no way to name a source. Everything
-- else in the corpus stays unreachable from the browser's credentials.
--
-- `refs` is a JSON array of explicit references parsed from the request, e.g.
-- [{"book":"Philippians","chapter":4,"verseStart":6,"verseEnd":7}]. Those are
-- resolved directly and always rank above search hits.
create or replace function public.search_scripture(
  terms       text default null,
  refs        jsonb default '[]'::jsonb,
  match_count int default 5
)
returns table (
  id uuid, source_slug text, source_title text, ref text, book text,
  chapter_num int, verse_start int, verse_end int, text text,
  matched_by text, rank double precision
)
language sql
stable
security definer
set search_path = ''
as $$
  with bible as (
    select c.*
    from public.chunks c
    join public.sources s on s.id = c.source_id
    where s.is_scripture
      and s.licence = 'public-domain'
  ),
  wanted as (
    select r.book, r.chapter, r."verseStart" as verse_start, r."verseEnd" as verse_end
    from jsonb_to_recordset(coalesce(refs, '[]'::jsonb))
      as r(book text, chapter int, "verseStart" int, "verseEnd" int)
  ),
  by_ref as (
    select distinct on (b.id) b.id, b.source_id, b.ref, b.book, b.chapter_num,
           b.verse_start, b.verse_end, b.text, 'reference'::text as matched_by,
           1.0::double precision as rank
    from bible b
    join wanted w
      on lower(b.book) = lower(w.book)
     and b.chapter_num = w.chapter
     and (
       w.verse_start is null
       or (b.verse_start <= coalesce(w.verse_end, w.verse_start)
           and b.verse_end   >= w.verse_start)
     )
  ),
  q as (select websearch_to_tsquery('english', coalesce(terms, '')) as tsq),
  by_text as (
    select b.id, b.source_id, b.ref, b.book, b.chapter_num,
           b.verse_start, b.verse_end, b.text, 'search'::text as matched_by,
           ts_rank_cd(b.tsv, q.tsq)::double precision as rank
    from bible b
    cross join q
    where q.tsq is not null
      and q.tsq <> ''::tsquery
      and b.tsv @@ q.tsq
      and b.id not in (select r.id from by_ref r)
    order by rank desc, b.ordinal
    limit 50
  ),
  hits as (select * from by_ref union all select * from by_text)
  select h.id, s.slug, s.title, h.ref, h.book, h.chapter_num,
         h.verse_start, h.verse_end, h.text, h.matched_by, h.rank
  from hits h
  join public.sources s on s.id = h.source_id
  order by (h.matched_by = 'reference') desc, h.rank desc, h.book, h.chapter_num, h.verse_start
  limit greatest(1, least(coalesce(match_count, 5), 10));
$$;

comment on function public.search_scripture(text, jsonb, int) is
  'Public-domain scripture lookup for POST /api/prayer: explicit references first, then full-text. SECURITY DEFINER so the site needs no service-role key; it can read nothing else.';

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke execute on function public.match_chunks_by_embedding(extensions.vector, int, public.licence_tier[], uuid[]) from public, anon, authenticated;
revoke execute on function public.match_chunks_by_text(text, int, public.licence_tier[], uuid[])                   from public, anon, authenticated;
revoke execute on function public.chunks_sync_licence()                                                            from public, anon, authenticated;
revoke execute on function public.sources_propagate_licence()                                                      from public, anon, authenticated;

-- The site calls this one with the anon key; signed-in visitors use the same
-- route. Nothing else in the corpus is reachable through it.
revoke execute on function public.search_scripture(text, jsonb, int) from public;
grant  execute on function public.search_scripture(text, jsonb, int) to anon, authenticated;
