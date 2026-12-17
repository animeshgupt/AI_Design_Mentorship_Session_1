-- Teacher's work: one row per assignment you typed in and confirmed. The coach's reading of it
-- (formula, keys, split, minutes, steps, due date) is what you saw and saved; progress is read
-- from session_log ("routine:assignment:<id>:<key>" rows), never stored here.

create table if not exists assignments (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  raw text not null,
  title text not null,
  understood text not null,
  formula text,
  shape text not null default 'upDown',
  keys text[] not null default '{}',
  split text not null default 'spread',
  minutes_per_key int not null default 3,
  how_to text[] not null default '{}',
  due date not null,
  question text,
  status text not null default 'active'
);

-- Only the app's server (service role key) reads and writes this; RLS with no policies blocks
-- the public key.
alter table assignments enable row level security;
