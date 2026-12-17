-- Which key and which practice pattern each logged item used. Lets the app measure key
-- coverage and move an item up its pattern ladder (simple → complex) once the current
-- pattern is solid (src/lib/progression.ts). Both are null for older rows and for
-- routine items (the warm-up), which have no pattern.

alter table session_log add column if not exists key text;
alter table session_log add column if not exists pattern text;
