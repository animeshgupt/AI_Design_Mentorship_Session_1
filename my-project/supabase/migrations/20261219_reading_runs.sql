-- One row per finished reading-speed run on the Quiz page: 20 written notes against the clock.
-- median_ms is the middle time of the right answers (null when none were right). `day` is your
-- local date, as the app sends it. mode: 'mic' (played on the horn) or 'tap'.

create table if not exists reading_runs (
  id uuid primary key default gen_random_uuid(),
  day date not null,
  notes int not null,
  correct int not null,
  median_ms int,
  mode text not null default 'tap',
  created_at timestamptz not null default now()
);

-- Only the app's server (service role key) reads and writes this; RLS with no policies blocks
-- the public key.
alter table reading_runs enable row level security;
