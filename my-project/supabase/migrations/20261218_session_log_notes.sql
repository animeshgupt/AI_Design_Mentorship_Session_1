-- A one-line note per logged item ("tone thin", "fingers tripped on the break"), optional.
-- The adaptive coach reads the last two weeks of notes. Null for older rows and when you
-- leave the note empty.

alter table session_log add column if not exists notes text;
