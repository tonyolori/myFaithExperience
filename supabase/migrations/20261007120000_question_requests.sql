-- Faith Experience — questions people send from /ask when no published answer
-- fits. Someone types a question, sees the closest answers and notes (matched
-- in their browser), and may then choose to send it to be answered.
--
-- Rules, all enforced here rather than trusted to the client:
--   1. Write-only from the site. anon and authenticated may INSERT the
--      question, the consent flag and the crisis flag, and nothing else: no
--      select, update or delete, and no say over status. The inbox is read
--      with the service role (`npm run authoring -- inbox`), never by the app.
--   2. Anonymous. No user id, guest id, email or IP is stored.
--   3. Stored only with consent. A question about faith is sensitive personal
--      data under the NDPA (s.30), and this table is in the EU, so it is a
--      cross-border transfer too; the person ticks a box saying so, and the
--      check constraint refuses a row without it.
--   4. A request is closed by answering it (with the slug of the published
--      answer) or dismissing it; nothing else changes it.

create table public.question_requests (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  question      text not null check (char_length(trim(question)) between 10 and 500),
  consent       boolean not null check (consent),
  -- Set by the server from the deterministic crisis check, so the owner can
  -- read those first. The person already saw the support lines.
  crisis        boolean not null default false,
  status        text not null default 'new' check (status in ('new', 'answered', 'dismissed')),
  answered_slug text check (char_length(answered_slug) <= 200),
  closed_at     timestamptz,

  constraint question_requests_answered_has_slug check ((status = 'answered') = (answered_slug is not null)),
  constraint question_requests_closed_at check ((status = 'new') = (closed_at is null))
);

comment on table public.question_requests is
  'Anonymous, write-only questions sent from /ask with the sender''s consent. Read with the service role.';

create index question_requests_status_idx on public.question_requests (status, created_at desc);

alter table public.question_requests enable row level security;
alter table public.question_requests force row level security;

-- PostgREST grants new public tables to anon/authenticated by default; take
-- everything back and hand out INSERT on the three columns a sender sets.
revoke all on public.question_requests from anon, authenticated;
grant insert (question, consent, crisis) on public.question_requests to anon, authenticated;

create policy "question_requests_insert_anyone" on public.question_requests
  for insert to anon, authenticated
  with check (status = 'new' and answered_slug is null and closed_at is null);
