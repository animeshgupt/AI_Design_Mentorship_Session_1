-- Accounts: each person sees only their own practice.
--
-- Safe to run while the old, single-password app is still live: it only adds things. The old app
-- keeps working because the owner column may still be empty and the old unique keys stay.
-- After the new app is live and the owner has signed in once, run 20261225_people_required.sql.
--
-- Before anyone can sign in, put them on the invite list (Supabase › SQL Editor):
--   insert into public.invites (email, name, is_owner) values ('you@example.com', 'You', true);
--   insert into public.invites (email, name) values ('friend@example.com', 'Friend');

-- ─── Who may have an account ──────────────────────────────────────────────────

-- No policies and no grants: only the Supabase dashboard can read or change the invite list
create table public.invites (
  email text primary key check (email = lower(trim(email))),
  name text not null,
  is_owner boolean not null default false, -- gets the practice data from before there were accounts
  provider text not null default 'google', -- 'email' is only for test accounts
  created_at timestamptz not null default now()
);
create unique index invites_one_owner on public.invites (is_owner) where is_owner;
alter table public.invites enable row level security;
revoke all on public.invites from anon, authenticated;

-- Deleting an account is refused until its rows here are deleted, so nobody's log goes by accident
create table public.people (
  id uuid primary key references auth.users (id),
  name text not null,
  is_owner boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index people_one_owner on public.people (is_owner) where is_owner;
alter table public.people enable row level security;
revoke all on public.people from anon, authenticated;
grant select on public.people to authenticated, service_role;
create policy "Your own row" on public.people for select to authenticated using (id = (select auth.uid()));

-- ─── Every practice row belongs to someone ────────────────────────────────────

do $$
declare
  t text;
begin
  foreach t in array array[
    'session_log', 'practice_items', 'goals', 'pattern_progress', 'tune_progress', 'quiz_cards',
    'quiz_days', 'reading_runs', 'assignments', 'coach_decisions', 'weekly_reviews'
  ] loop
    -- Filled in with whoever is signed in; empty when the old app writes
    execute format('alter table public.%I add column owner uuid default auth.uid() references public.people (id)', t);
    execute format('create index %I on public.%I (owner)', t || '_owner', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated, service_role', t);
    execute format(
      'create policy "Your own rows" on public.%I for all to authenticated using (owner = (select auth.uid())) with check (owner = (select auth.uid()))',
      t
    );
  end loop;
end $$;

-- The same card, day, key or rung can now exist once per person
create unique index quiz_cards_owner_key on public.quiz_cards (owner, card_key);
create unique index quiz_days_owner_key on public.quiz_days (owner, day);
create unique index pattern_progress_owner_key on public.pattern_progress (owner, item_id, pattern, written_key);
create unique index tune_progress_owner_key on public.tune_progress (owner, tune_id, start_bar, end_bar, rung);

-- ─── Signing in for the first time ────────────────────────────────────────────

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- Gives rows nobody owns yet to the owner
create function private.claim_unowned(person uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t text;
begin
  foreach t in array array[
    'session_log', 'practice_items', 'goals', 'pattern_progress', 'tune_progress', 'quiz_cards',
    'quiz_days', 'reading_runs', 'assignments', 'coach_decisions', 'weekly_reviews'
  ] loop
    execute format('update public.%I set owner = $1 where owner is null', t) using person;
  end loop;
end $$;

-- Runs when Supabase creates an account. Not invited: it fails, so no account is made
create function private.welcome() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  invite public.invites;
begin
  select * into invite from public.invites
    where email = lower(new.email) and provider = new.raw_app_meta_data ->> 'provider';
  if not found then
    raise exception 'not invited';
  end if;
  insert into public.people (id, name, is_owner) values (new.id, invite.name, invite.is_owner);
  if invite.is_owner then
    perform private.claim_unowned(new.id);
  end if;
  return new;
end $$;
revoke all on function private.claim_unowned(uuid), private.welcome() from public, anon, authenticated;

create trigger welcome after insert on auth.users for each row execute function private.welcome();

-- ─── Uploads: private, one folder per person ──────────────────────────────────

insert into storage.buckets (id, name, public) values ('SheetMusic', 'SheetMusic', false), ('Recordings', 'Recordings', false)
  on conflict (id) do update set public = false;
create policy "Your own folder" on storage.objects for all to authenticated
  using (bucket_id in ('SheetMusic', 'Recordings') and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id in ('SheetMusic', 'Recordings') and (storage.foldername(name))[1] = (select auth.uid())::text);
