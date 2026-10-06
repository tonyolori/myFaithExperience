-- Faith Experience — feedback: general notes about the site, and notes on
-- AI-written content (personal prayers now, drafted answers later).
--
-- Rules, all enforced here rather than trusted to the client:
--   1. Write-only from the site. anon and authenticated may INSERT and do
--      nothing else: no select, update or delete. Feedback is read in the
--      Supabase dashboard (service role), never through the app.
--   2. Anonymous. No user id, guest id, email or IP is stored.
--   3. What someone wrote to the model, and what it wrote back, are kept only
--      when they switched "include what I wrote" on (include_content). The
--      check constraint refuses content without that flag, so a buggy or
--      hand-made request cannot store it either.
--   4. Every field is bounded; issue and category slugs come from fixed lists
--      that mirror lib/feedback/options.ts (a unit test keeps them in step).

create table public.feedback (
  id              uuid primary key default gen_random_uuid(),
  created_at      timestamptz not null default now(),
  kind            text not null check (kind in ('general', 'prayer', 'answer')),
  -- General feedback only.
  category        text check (category in ('problem', 'idea', 'content', 'other')),
  -- AI feedback only.
  rating          text check (rating in ('helpful', 'not_helpful')),
  issues          text[] not null default '{}' check (
    cardinality(issues) <= 10 and issues <@ array[
      'reference-doesnt-fit', 'reference-wrong', 'missed-situation',
      'citation-unsupported', 'misquote', 'didnt-answer',
      'tone', 'harmful', 'other'
    ]::text[]
  ),
  message         text check (char_length(message) <= 2000),
  include_content boolean not null default false,
  request_text    text check (char_length(request_text) <= 1000),
  response_text   text check (char_length(response_text) <= 4000),
  scripture_refs  text[] not null default '{}' check (cardinality(scripture_refs) <= 10),
  -- Which piece of content, for answers (a question slug); null for prayers,
  -- which are never stored and so have no id.
  content_ref     text check (char_length(content_ref) <= 200),
  page            text check (char_length(page) <= 200),

  constraint feedback_content_needs_consent check (
    include_content or (request_text is null and response_text is null)
  ),
  constraint feedback_general_shape check (
    kind <> 'general' or (category is not null and message is not null
                          and rating is null and cardinality(issues) = 0
                          and not include_content)
  ),
  constraint feedback_ai_shape check (
    kind = 'general' or category is null
  ),
  constraint feedback_not_empty check (
    rating is not null or cardinality(issues) > 0
    or coalesce(char_length(trim(message)), 0) > 0
  )
);

comment on table public.feedback is
  'Anonymous, write-only feedback. request_text/response_text only with include_content (the user''s explicit choice).';

create index feedback_created_at_idx on public.feedback (created_at desc);
create index feedback_kind_idx on public.feedback (kind, created_at desc);

alter table public.feedback enable row level security;
alter table public.feedback force row level security;

-- PostgREST grants new public tables to anon/authenticated by default; take
-- everything back and hand out INSERT alone.
revoke all on public.feedback from anon, authenticated;
grant insert on public.feedback to anon, authenticated;

create policy "feedback_insert_anyone" on public.feedback
  for insert to anon, authenticated
  with check (true);
