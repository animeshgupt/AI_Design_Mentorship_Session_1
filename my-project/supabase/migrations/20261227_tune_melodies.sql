-- The melodies you had written out from your own recordings, with your fixes: one per person,
-- recording and chorus. Only notes are kept, never the audio.
--
-- Safe to run while the previous version of the app is live: it only adds a table.

create table public.tune_melodies (
  owner uuid not null default auth.uid() references public.people (id),
  youtube_id text not null check (length(youtube_id) <= 20), -- the recording its bars were timed on
  start_bar integer not null check (start_bar >= 0),         -- the bar of that recording the chorus starts on
  tune_id text not null,
  notes jsonb not null check (jsonb_typeof(notes) = 'array'), -- [{ at, beats, midi }], concert pitch, in beats from the chorus's bar 1
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner, youtube_id, start_bar)
);
alter table public.tune_melodies enable row level security;
revoke all on public.tune_melodies from anon, authenticated;
grant select, insert, update, delete on public.tune_melodies to authenticated, service_role;
create policy "Your own rows" on public.tune_melodies for all to authenticated
  using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
