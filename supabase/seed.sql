-- Local development seed. Applied by `supabase start` / `supabase db reset`.
-- Never run against production.
--
-- Creates one signed-up user with a little data on the server, so that signing
-- in locally (magic link via http://localhost:54324, or the seeded password
-- below via the Supabase Studio) demonstrates `pullAll()` bringing an
-- account's data down to a fresh browser.
--
--   email:    dev@myfaithexperience.local
--   password: myfaithexperience-dev   (passwords are never offered in the UI; this is for
--                           Studio / API testing only)

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
) values (
  '00000000-0000-0000-0000-000000000000',
  '11111111-1111-4111-8111-111111111111',
  'authenticated', 'authenticated',
  'dev@myfaithexperience.local',
  extensions.crypt('myfaithexperience-dev', extensions.gen_salt('bf')),
  now(),
  '{"provider": "email", "providers": ["email"]}'::jsonb,
  '{"full_name": "Tony Dev"}'::jsonb,
  now(), now(), '', '', '', ''
)
on conflict (id) do nothing;

insert into auth.identities (
  id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
) values (
  gen_random_uuid(),
  '11111111-1111-4111-8111-111111111111',
  '11111111-1111-4111-8111-111111111111',
  '{"sub": "11111111-1111-4111-8111-111111111111", "email": "dev@myfaithexperience.local"}'::jsonb,
  'email', now(), now(), now()
)
on conflict (provider_id, provider) do nothing;

-- The on_auth_user_created trigger has created the profile. Give the account
-- a saved book, a bookmark and three activity days.
insert into public.saved_books (user_id, book_slug, title, author, saved_at, done, progress, progress_label, updated_at)
values (
  '11111111-1111-4111-8111-111111111111',
  'a-praying-life', 'A praying life', 'Paul Miller',
  now() - interval '3 days', false, 0.3, 'chapter 3', now() - interval '1 day'
)
on conflict (user_id, book_slug) do nothing;

insert into public.bookmarks (user_id, item_type, item_slug, updated_at)
values ('11111111-1111-4111-8111-111111111111', 'prayer', 'a-prayer-for-anxious-nights', now() - interval '2 days')
on conflict (user_id, item_type, item_slug) do nothing;

insert into public.activity_days (user_id, day, updated_at)
values
  ('11111111-1111-4111-8111-111111111111', current_date - 1, now()),
  ('11111111-1111-4111-8111-111111111111', current_date - 2, now()),
  ('11111111-1111-4111-8111-111111111111', current_date - 4, now())
on conflict (user_id, day) do nothing;
