-- The pattern coach (src/lib/patternCoach.ts): per practice item, pattern and written key,
-- the best clean tempo so far and whether it reached the pattern's target tempo.
-- A pattern rung is learned when all 12 keys have reached_target.

create table if not exists pattern_progress (
  item_id text not null,
  pattern text not null,
  written_key text not null,
  best_bpm int not null default 0,
  reached_target boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (item_id, pattern, written_key)
);
