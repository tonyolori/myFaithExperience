-- Faith Experience — initial schema.
--
-- One table per Dexie table (see lib/store/db.ts), plus `profiles` and
-- `generated_prayers`. Column names are the snake_case spelling of the Dexie
-- fields so that lib/store/sync/codec.ts is a rename, not a translation.
--
-- Authorisation is Row-Level Security and nothing else: every table is
-- `enable` + `force`, deny by default, and each policy is `user_id = auth.uid()`.
-- The anon key that ships to the browser is safe only because of this file.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Last write wins by updated_at. A row whose incoming updated_at is older than
-- what is stored is silently skipped (BEFORE UPDATE returning NULL). This is
-- the entire conflict rule; it is single-user personal data.
create or replace function public.lww_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.updated_at < old.updated_at then
    return null;
  end if;
  return new;
end;
$$;

-- profiles.updated_at bookkeeping (profiles are not LWW-merged from devices).
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- profiles — id = auth.uid()
-- ---------------------------------------------------------------------------
create table public.profiles (
  id                       uuid primary key references auth.users (id) on delete cascade,
  display_name             text,
  -- Article 9 consent. NULL means the user has NOT agreed to store raw
  -- assessment answers; see enforce_answers_consent() below.
  consent_faith_answers_at timestamptz,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);
comment on column public.profiles.consent_faith_answers_at is
  'When the user ticked "Save my individual answers". NULL = no consent; assessments.answers is forced NULL.';

create trigger profiles_touch_updated_at
  before update on public.profiles
  for each row execute function public.touch_updated_at();

-- Create a profile row for every new auth user. Display name comes from the
-- OAuth provider when there is one (Google sends full_name / name).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    nullif(
      coalesce(
        new.raw_user_meta_data ->> 'full_name',
        new.raw_user_meta_data ->> 'name',
        new.raw_user_meta_data ->> 'display_name',
        ''
      ),
      ''
    )
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- assessments  ⇄  Dexie `assessments`
-- ---------------------------------------------------------------------------
create table public.assessments (
  id              uuid primary key,
  user_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  version         int  not null default 1,
  taken_at        timestamptz not null,                 -- Dexie startedAt
  completed_at    timestamptz,                          -- Dexie completedAt
  status          text not null check (status in ('in_progress', 'complete')),
  current_idx     int  not null default 0,              -- Dexie idx
  -- Derived results. These sync by default.
  scores          jsonb,                                -- {bible: 72.5, prayer: ...}
  levels          jsonb,                                -- {bible: "Growing", ...}
  overall         numeric(5, 2),
  overall_level   text,
  focus_areas     text[],
  tags            text[],
  doubt_frequency int check (doubt_frequency between 0 and 4),
  -- Raw per-question responses: religious beliefs, Article 9 special-category
  -- data. NULL unless profiles.consent_faith_answers_at is set (enforced by
  -- trigger, not just by the client).
  answers         jsonb,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null
);
comment on column public.assessments.answers is
  'Special-category data (religious beliefs). Forced NULL unless the profile has consent_faith_answers_at.';
create index assessments_user_id_idx on public.assessments (user_id);

-- Server-side guarantee for the privacy rule: answers can only be stored when
-- the owning profile carries consent. Runs as the invoker so RLS still applies
-- to the profile lookup (a user can only ever see their own profile).
create or replace function public.enforce_answers_consent()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.answers is not null and not exists (
    select 1
    from public.profiles p
    where p.id = new.user_id
      and p.consent_faith_answers_at is not null
  ) then
    new.answers := null;
  end if;
  return new;
end;
$$;

create trigger assessments_enforce_consent
  before insert or update on public.assessments
  for each row execute function public.enforce_answers_consent();

create trigger assessments_lww
  before update on public.assessments
  for each row execute function public.lww_guard();

-- ---------------------------------------------------------------------------
-- bookmarks  ⇄  Dexie `bookmarks`
-- ---------------------------------------------------------------------------
create table public.bookmarks (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  item_type  text not null default 'prayer' check (item_type in ('prayer', 'question', 'resource')),
  item_slug  text not null,                              -- Dexie slug
  created_at timestamptz not null default now(),
  updated_at timestamptz not null,
  unique (user_id, item_type, item_slug)
);

create trigger bookmarks_lww
  before update on public.bookmarks
  for each row execute function public.lww_guard();

-- ---------------------------------------------------------------------------
-- saved_books  ⇄  Dexie `books`
-- Reading progress lives on the same row as it does in Dexie (progress 0–1 and
-- a free-text label), rather than in a separate reading_progress table.
-- ---------------------------------------------------------------------------
create table public.saved_books (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  book_slug      text not null,                          -- Dexie slug
  title          text not null,
  author         text not null,
  saved_at       timestamptz not null,
  done           boolean not null default false,
  progress       real not null default 0 check (progress >= 0 and progress <= 1),
  progress_label text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null,
  unique (user_id, book_slug)
);

create trigger saved_books_lww
  before update on public.saved_books
  for each row execute function public.lww_guard();

-- ---------------------------------------------------------------------------
-- activity_days  ⇄  Dexie `activity`
-- A set of dates, not a counter. "There's no streak to lose."
-- ---------------------------------------------------------------------------
create table public.activity_days (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day        date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null,
  unique (user_id, day)
);

create trigger activity_days_lww
  before update on public.activity_days
  for each row execute function public.lww_guard();

-- ---------------------------------------------------------------------------
-- generated_prayers  ⇄  Dexie `generatedPrayers`
-- Only rows the user explicitly chose to save. The text the user typed to
-- request the prayer is never stored anywhere.
-- ---------------------------------------------------------------------------
create table public.generated_prayers (
  id             uuid primary key,
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  prayer_text    text not null,
  scripture_refs text[] not null default '{}',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null
);
create index generated_prayers_user_id_idx on public.generated_prayers (user_id);

create trigger generated_prayers_lww
  before update on public.generated_prayers
  for each row execute function public.lww_guard();

-- ---------------------------------------------------------------------------
-- Row-Level Security: enabled AND forced on every table, deny by default.
-- ---------------------------------------------------------------------------
alter table public.profiles          enable row level security;
alter table public.profiles          force  row level security;
alter table public.assessments       enable row level security;
alter table public.assessments       force  row level security;
alter table public.bookmarks         enable row level security;
alter table public.bookmarks         force  row level security;
alter table public.saved_books       enable row level security;
alter table public.saved_books       force  row level security;
alter table public.activity_days     enable row level security;
alter table public.activity_days     force  row level security;
alter table public.generated_prayers enable row level security;
alter table public.generated_prayers force  row level security;

-- The anon role gets nothing at all; only signed-in users touch these tables.
revoke all on public.profiles          from anon;
revoke all on public.assessments       from anon;
revoke all on public.bookmarks         from anon;
revoke all on public.saved_books       from anon;
revoke all on public.activity_days     from anon;
revoke all on public.generated_prayers from anon;

-- profiles: keyed by id rather than user_id.
create policy "profiles_select_own" on public.profiles
  for select to authenticated using (id = auth.uid());
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated with check (id = auth.uid());
create policy "profiles_update_own" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy "profiles_delete_own" on public.profiles
  for delete to authenticated using (id = auth.uid());

-- Every user-data table: the same four policies on user_id.
do $$
declare
  t text;
begin
  foreach t in array array['assessments', 'bookmarks', 'saved_books', 'activity_days', 'generated_prayers']
  loop
    execute format(
      'create policy %I on public.%I for select to authenticated using (user_id = auth.uid())',
      t || '_select_own', t);
    execute format(
      'create policy %I on public.%I for insert to authenticated with check (user_id = auth.uid())',
      t || '_insert_own', t);
    execute format(
      'create policy %I on public.%I for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())',
      t || '_update_own', t);
    execute format(
      'create policy %I on public.%I for delete to authenticated using (user_id = auth.uid())',
      t || '_delete_own', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Data-rights and consent RPCs. All run as the invoker (RLS applies) except
-- delete_my_account, which must reach auth.users.
-- ---------------------------------------------------------------------------

-- Grant or revoke consent to store raw assessment answers. Revoking nulls
-- every stored answers column for this user in the same transaction.
create or replace function public.set_answers_consent(granted boolean)
returns timestamptz
language plpgsql
set search_path = ''
as $$
declare
  stamp timestamptz;
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  if granted then
    update public.profiles
      set consent_faith_answers_at = coalesce(consent_faith_answers_at, now())
      where id = auth.uid()
      returning consent_faith_answers_at into stamp;
  else
    update public.profiles
      set consent_faith_answers_at = null
      where id = auth.uid();
    update public.assessments
      set answers = null
      where user_id = auth.uid() and answers is not null;
    stamp := null;
  end if;

  return stamp;
end;
$$;

-- Everything the server holds about the signed-in user, as one JSON document.
create or replace function public.export_my_data()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'exported_at', now(),
    'user_id', auth.uid(),
    'profile', (select to_jsonb(p) from public.profiles p where p.id = auth.uid()),
    'assessments', coalesce(
      (select jsonb_agg(to_jsonb(a) order by a.taken_at)
         from public.assessments a where a.user_id = auth.uid()), '[]'::jsonb),
    'bookmarks', coalesce(
      (select jsonb_agg(to_jsonb(b) order by b.created_at)
         from public.bookmarks b where b.user_id = auth.uid()), '[]'::jsonb),
    'saved_books', coalesce(
      (select jsonb_agg(to_jsonb(s) order by s.saved_at)
         from public.saved_books s where s.user_id = auth.uid()), '[]'::jsonb),
    'activity_days', coalesce(
      (select jsonb_agg(to_jsonb(d) order by d.day)
         from public.activity_days d where d.user_id = auth.uid()), '[]'::jsonb),
    'generated_prayers', coalesce(
      (select jsonb_agg(to_jsonb(g) order by g.created_at)
         from public.generated_prayers g where g.user_id = auth.uid()), '[]'::jsonb)
  );
$$;

-- Delete the signed-in user. Cascades through every table above via the
-- foreign keys, and through auth.identities / auth.sessions via Supabase's
-- own. SECURITY DEFINER only because auth.users is not writable by
-- `authenticated`; it can only ever delete auth.uid().
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;

revoke execute on function public.set_answers_consent(boolean) from public, anon;
revoke execute on function public.export_my_data()             from public, anon;
revoke execute on function public.delete_my_account()          from public, anon;
grant  execute on function public.set_answers_consent(boolean) to authenticated;
grant  execute on function public.export_my_data()             to authenticated;
grant  execute on function public.delete_my_account()          to authenticated;

-- Trigger functions are never called directly.
revoke execute on function public.lww_guard()               from public, anon, authenticated;
revoke execute on function public.touch_updated_at()        from public, anon, authenticated;
revoke execute on function public.handle_new_user()         from public, anon, authenticated;
revoke execute on function public.enforce_answers_consent() from public, anon, authenticated;
