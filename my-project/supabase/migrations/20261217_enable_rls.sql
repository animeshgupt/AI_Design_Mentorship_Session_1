-- Row Level Security on every app table. The app talks to Supabase only from its server, with
-- the service role key, which bypasses RLS, so the app keeps working. With RLS on and no
-- policies, the public (anon) key can't read or write anything. Safe to run more than once.

alter table if exists goals            enable row level security;
alter table if exists practice_items   enable row level security;
alter table if exists session_log      enable row level security;
alter table if exists pattern_progress enable row level security;
alter table if exists tune_progress    enable row level security;
alter table if exists tune_segments    enable row level security;
alter table if exists quiz_cards       enable row level security;
alter table if exists quiz_days        enable row level security;
alter table if exists coach_decisions  enable row level security;
