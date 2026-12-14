-- The tune learning ladder (src/lib/tuneLadder.ts): one row per rung done, per part of the
-- form (bars, 1-based inclusive) or for the whole tune (start_bar = end_bar = 0).
-- Rungs: listen, sing, melody, roots, guides, arpeggios, recording, keys, improv,
-- and review-1 … review-4 for the spaced reviews after the ladder.
-- Deleting a row undoes that rung.

create table if not exists tune_progress (
  tune_id text not null,
  start_bar int not null,
  end_bar int not null,
  rung text not null,
  completed_at timestamptz not null default now(),
  primary key (tune_id, start_bar, end_bar, rung)
);

-- Parts already marked "learned" in the old tune player count as Sing and Melody done
-- (only if tune_segments exists: its migration may never have been run)
do $$
begin
  if to_regclass('public.tune_segments') is not null then
    insert into tune_progress (tune_id, start_bar, end_bar, rung, completed_at)
    select tune_id, start_bar, end_bar, r.rung, learned_at
    from tune_segments, (values ('sing'), ('melody')) as r(rung)
    on conflict do nothing;
  end if;
end $$;
