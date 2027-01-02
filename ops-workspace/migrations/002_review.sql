-- The engineer's note and the contract plan come from the tools, like everything else they hold.
alter table jobs add column note text;
alter table customers add column plan text not null default 'none' check (plan in ('none', 'callouts'));

-- One review per job. The version is checked on every save, so two people can't overwrite each other.
create table reviews (
  workspace_id text not null, job_id text not null,
  version integer not null, body jsonb not null,
  primary key (workspace_id, job_id)
);
alter table reviews enable row level security;
alter table reviews force row level security;
create policy own_workspace on reviews using (workspace_id = current_setting('app.workspace', true)) with check (workspace_id = current_setting('app.workspace', true));
grant select, insert, update, delete on reviews to ops_app;
