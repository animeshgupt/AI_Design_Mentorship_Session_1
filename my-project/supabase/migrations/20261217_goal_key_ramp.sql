-- The pattern coach's ramp, per skill goal: how many new keys a session gets (2 to start, up to
-- 4), and how many sessions in a row went well (every new key clean at target, rated 3+).
-- Two in a row add a key; a miss takes one away. See nextRamp in src/lib/patternCoach.ts.

alter table goals add column if not exists new_keys int not null default 2;
alter table goals add column if not exists ramp_streak int not null default 0;
