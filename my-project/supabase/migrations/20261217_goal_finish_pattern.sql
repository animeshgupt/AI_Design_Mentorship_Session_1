-- A skill goal can finish at a pattern on its ladder (e.g. "straight": done once all 12 keys are
-- clean at target tempo straight up and down) instead of climbing the whole ladder.
-- Null = the whole ladder. While a goal finishes at its item's current pattern, the item stays
-- on that pattern rather than moving up.

alter table goals add column if not exists finish_pattern text;
