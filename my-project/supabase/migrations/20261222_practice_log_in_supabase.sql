-- The Practice Log moves from Notion into practice_items, so one table holds each item and its
-- practice history (it used to hold only the history, keyed by the Notion page id). Items keep
-- their old Notion page ids as notion_id, so session_log, goals and pattern_progress still match.
-- Deleting an item from the app sets archived_at (restorable), it never removes the row.

alter table practice_items
  add column if not exists notes text not null default '',
  add column if not exists sheet_music_url text not null default '',
  add column if not exists time_signature text not null default '',
  add column if not exists subdivision text not null default '',
  add column if not exists tempo_bpm integer,
  add column if not exists concepts text[] not null default '{}',
  add column if not exists pattern text not null default '',
  add column if not exists source text not null default '',
  add column if not exists tune text not null default '', -- a tune id, or "for:<goal ref>"
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists archived_at timestamptz,
  -- Your own practice broken down in the Coach chat (degrees, keys, steps, minutes per key)
  add column if not exists breakdown jsonb;
