-- The daily quiz's spaced review: one row per card you've answered. A right answer moves the
-- card up 1 → 3 → 7 → 21 → 60 days; a wrong one sends it back to 1 (and counts a lapse).
-- Cards missed twice or more are the weak spots the coach's weekly review mentions.

create table if not exists quiz_cards (
  id uuid primary key default gen_random_uuid(),
  card_key text not null unique,      -- e.g. "spell:dorian:D", "connect:bar:autumn-leaves:5"
  kind text not null,                 -- spell | name | connect | hear
  due_on date not null,
  interval_days int not null default 0,
  ease real not null default 2.5,
  last_result text check (last_result in ('right', 'wrong')),
  reps int not null default 0,
  lapses int not null default 0,      -- times answered wrong
  introduced_on date,                 -- first answered
  last_seen_on date
);
create index if not exists quiz_cards_due_on on quiz_cards (due_on);
