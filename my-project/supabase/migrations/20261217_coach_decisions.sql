-- The adaptive coach's decisions: what it changed in a plan (or suggested), why, and whether
-- you kept it ('applied') or chose the usual way ('overridden'). The coach reads recent ones
-- before planning. Without this table the coach still works; it just doesn't keep a history.

create table if not exists coach_decisions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  point text not null,            -- pre-session | after-rung | weekly
  goal_id uuid null,
  kind text not null,             -- focus | rung | keys | tempo | drill | review
  payload jsonb not null default '{}'::jsonb,
  reason text not null,
  status text not null default 'applied' check (status in ('applied', 'overridden'))
);

create index if not exists coach_decisions_created_at on coach_decisions (created_at desc);
