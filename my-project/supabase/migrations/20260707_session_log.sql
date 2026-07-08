-- Records one row per practice item every time a session is logged.
-- Powers the streak calendar and "Recently Practiced" panel — Notion only
-- stores each item's single latest practice date, which isn't enough to
-- reconstruct day-by-day history.

create table session_log (
  id bigint generated always as identity primary key,
  notion_id text not null,
  topic text not null,
  minutes_practiced integer not null,
  self_rating integer not null,
  practiced_at date not null default current_date,
  created_at timestamptz not null default now()
);

create index session_log_practiced_at_idx on session_log (practiced_at);
