-- User-set practice goals: a named group of existing practice-item topics
-- (by Notion ID) with an optional, freely-adjustable target date. Progress
-- (frequency + rating) is always computed from session_log/practice_items,
-- never stored here.

create table goals (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  topic_ids text[] not null default '{}',
  target_date date,
  created_at timestamptz not null default now()
);
