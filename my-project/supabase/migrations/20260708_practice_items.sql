-- System-memory state per practice item, upserted on session submit.
-- Meant to drive future plan generation (rating -> gap -> times practiced
-- tiebreaker) without re-deriving it from a live Notion read each time.

create table practice_items (
  notion_id text primary key,
  topic text not null,
  last_rating integer,
  last_practiced date,
  times_practiced integer not null default 0,
  total_minutes integer not null default 0,
  tempo_target text,
  spaced_repetition_interval integer,
  updated_at timestamptz not null default now()
);
