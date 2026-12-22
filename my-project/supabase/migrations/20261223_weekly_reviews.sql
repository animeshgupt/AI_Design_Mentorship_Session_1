-- The weekly review, run by itself before the Thursday lesson (Vercel cron, see vercel.json) or
-- on demand from the coach panel. Today shows the latest one; its suggestions are applied or
-- skipped one by one, as before.
create table if not exists weekly_reviews (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  source text not null default 'auto', -- 'auto' (the Thursday run) or 'asked' (the coach panel)
  summary text not null default '',
  proposals jsonb not null default '[]'::jsonb -- [{ id, kind, goalId, part, label, reason, proposal }]
);
create index if not exists weekly_reviews_created_at on weekly_reviews (created_at desc);
-- Same as the other tables: RLS on, no policies; the app uses the service role
alter table weekly_reviews enable row level security;
