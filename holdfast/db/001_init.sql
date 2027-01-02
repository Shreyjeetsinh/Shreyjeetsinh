-- One row per agent run. `fence` goes up each time a worker takes the run, and every
-- later write has to name the current value, so a worker that lost the run can't write.
create table runs (
  id            uuid primary key default gen_random_uuid(),
  tenant        text not null,
  agent         text not null,
  request_key   text,
  input         jsonb not null,
  status        text not null default 'queued' check (status in ('queued','running','waiting','done','failed')),
  output        jsonb,
  error         text,
  worker        text,
  fence         bigint not null default 0,
  lease_until   timestamptz,
  wake_at       timestamptz not null default now(),
  budget_micros bigint not null,
  spent_micros  bigint not null default 0,
  created_at    timestamptz not null default now(),
  finished_at   timestamptz,
  unique (tenant, request_key)
);
create index runs_ready  on runs (wake_at)     where status = 'queued';
create index runs_leased on runs (lease_until) where status = 'running';
create index runs_recent on runs (tenant, created_at desc);

-- The journal. A tool step is written as 'intended' before the call and 'done' after it,
-- so a crash in between leaves evidence that the outcome is unknown.
create table steps (
  run_id      uuid not null references runs (id) on delete cascade,
  seq         int not null,
  kind        text not null check (kind in ('model','tool','approval')),
  name        text not null,
  state       text not null check (state in ('intended','waiting','done')),
  request     jsonb not null,
  result      jsonb,
  tries       int not null default 0, -- times it was sent, counting sends cut short by a crash
  failures    int not null default 0, -- times the service failed or went silent while we watched
  cost_micros bigint not null default 0,
  worker      text,
  started_at  timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  primary key (run_id, seq)
);
