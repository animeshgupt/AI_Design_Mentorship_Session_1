-- One kind of goal: a tune or a skill (a Foundations concept), with an optional target date.
-- Up to 3 are active (enforced in the app); more wait as "next"; finished ones stay as "done"
-- with the date they were finished. Replaces the old "group of practice items" goals and the
-- "tune:<id>" rows used for the goal tune.

alter table goals
  add column if not exists kind text check (kind in ('tune', 'skill')),
  add column if not exists tune_id text,
  add column if not exists concept_id text,
  add column if not exists label text,
  add column if not exists status text not null default 'active' check (status in ('active', 'next', 'done')),
  add column if not exists position int not null default 0,
  add column if not exists finished_at timestamptz,
  alter column title drop not null;

-- The goal tune set before this migration becomes an active tune goal
update goals
set kind = 'tune', tune_id = substring(topic_ids[1] from 6)
where kind is null and topic_ids[1] like 'tune:%';

-- Old "group of practice items" goals have no tune or skill to point at
delete from goals where kind is null;
