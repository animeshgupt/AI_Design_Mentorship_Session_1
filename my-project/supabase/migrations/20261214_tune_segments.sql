-- Parts of a tune marked "learned" in the session player's tune tools: a bar range of the
-- tune's form (1-based, inclusive), e.g. bars 9–16 = the bridge of an AABA tune.
-- One row per tune + part; deleting the row un-learns it.

create table if not exists tune_segments (
  tune_id text not null,
  start_bar int not null,
  end_bar int not null,
  label text,
  learned_at timestamptz not null default now(),
  primary key (tune_id, start_bar, end_bar)
);
