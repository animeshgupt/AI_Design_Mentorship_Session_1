-- One row per day you finished the daily quiz set (free practice doesn't count). The Quiz page's
-- streak is the run of days in a row ending today or yesterday; "best" is the longest run.
-- `day` is your local date, as the app sends it.

create table if not exists quiz_days (
  day date primary key,
  cards int not null default 0,       -- cards answered in today's set
  correct int not null default 0,     -- right on the first try
  completed_at timestamptz not null default now()
);

-- Only the app's server (service role key) reads and writes this; RLS with no policies blocks
-- the public key.
alter table quiz_days enable row level security;
