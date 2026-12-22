-- Profiles (name, instrument, lesson day and time) and what each person's coach costs.
--
-- Safe to run while the previous version of the app is live: it only adds things, and that version
-- reads none of them. Run it before the new version goes live.

alter table public.people
  add column instrument text check (instrument in ('alto', 'tenor')), -- empty until they fill in their profile
  add column lesson_day smallint check (lesson_day between 0 and 6),  -- 0 = Sunday; empty = no lessons
  add column lesson_time time,                                         -- their local time
  add column time_zone text check (length(time_zone) <= 64),
  add constraint people_name_length check (length(name) between 1 and 40),
  add constraint people_lesson check ((lesson_day is null) = (lesson_time is null));

-- You may change your own profile, but not whose account it is or who the owner is
grant update (name, instrument, lesson_day, lesson_time, time_zone) on public.people to authenticated;
create policy "Change your own profile" on public.people for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- What the app assumed until now, so the owner isn't asked again
update public.people set instrument = 'alto', lesson_day = 4, lesson_time = '17:00', time_zone = 'America/Chicago' where is_owner;

-- One row per answer from Claude. Nobody can change or delete theirs, so the monthly cap holds
create table public.coach_usage (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references public.people (id),
  created_at timestamptz not null default now(),
  purpose text not null,
  model text not null,
  input_tokens integer not null,
  output_tokens integer not null,
  cost_usd numeric(10, 6) not null check (cost_usd >= 0)
);
create index coach_usage_owner_month on public.coach_usage (owner, created_at);
alter table public.coach_usage enable row level security;
revoke all on public.coach_usage from anon, authenticated;
grant select, insert on public.coach_usage to authenticated, service_role;
create policy "See your own" on public.coach_usage for select to authenticated using (owner = (select auth.uid()));
create policy "Add your own" on public.coach_usage for insert to authenticated with check (owner = (select auth.uid()));
