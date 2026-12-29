-- Every synced table keeps where a row came from: the tool's own id, when the tool
-- last changed it, and when we last read it. Money is stored in cents.
--
-- There are no foreign keys between synced tables on purpose. The tools deliver in
-- any order, so an invoice can arrive before the job it belongs to.

create table customers (
  workspace_id text not null, id text not null,
  name text not null, renews_on date, contract_value integer not null,
  source_updated_at timestamptz not null, synced_at timestamptz not null,
  primary key (workspace_id, id)
);

create table jobs (
  workspace_id text not null, id text not null,
  customer_id text not null, ticket_id text,
  kind text not null check (kind in ('service', 'breakdown', 'repair')),
  status text not null check (status in ('booked', 'finished')),
  booked_for date not null, finished_on date, engineer text, value integer not null,
  source_updated_at timestamptz not null, synced_at timestamptz not null,
  primary key (workspace_id, id),
  check (status <> 'finished' or finished_on is not null)
);

create table invoices (
  workspace_id text not null, id text not null,
  customer_id text not null, job_id text,
  status text not null check (status in ('draft', 'sent', 'paid')),
  issued_on date not null, due_on date not null, amount integer not null,
  source_updated_at timestamptz not null, synced_at timestamptz not null,
  primary key (workspace_id, id)
);

create table tickets (
  workspace_id text not null, id text not null,
  customer_id text not null, subject text not null,
  priority text not null check (priority in ('urgent', 'normal')),
  status text not null check (status in ('open', 'closed')),
  opened_on date not null, visit_promised date,
  source_updated_at timestamptz not null, synced_at timestamptz not null,
  primary key (workspace_id, id)
);

create table sync_runs (
  workspace_id text not null, id bigint generated always as identity primary key,
  source text not null, at timestamptz not null, ok boolean not null, attempts integer not null,
  added integer not null, changed integer not null, same integer not null, older integer not null,
  rejected jsonb not null default '[]', error text
);

create table item_state (
  workspace_id text not null, item_key text not null,
  owner text, done boolean not null default false,
  primary key (workspace_id, item_key)
);

create table activity (
  workspace_id text not null, id bigint generated always as identity primary key,
  item_key text not null, at timestamptz not null, who text not null, what text not null
);

create index jobs_finished on jobs (workspace_id, finished_on) where status = 'finished';
create index jobs_breakdowns on jobs (workspace_id, customer_id, finished_on) where kind = 'breakdown';
create index jobs_ticket on jobs (workspace_id, ticket_id) where ticket_id is not null;
create index invoices_job on invoices (workspace_id, job_id) where job_id is not null;
create index invoices_unpaid on invoices (workspace_id, due_on) where status = 'sent';
create index tickets_open on tickets (workspace_id, customer_id) where status = 'open';
create index sync_runs_latest on sync_runs (workspace_id, source, id desc);
create index activity_item on activity (workspace_id, item_key, id);

-- One customer's workspace can never read another's, even if a query forgets to ask.
-- The app sets app.workspace at the start of each transaction.
do $$
declare t text;
begin
  foreach t in array array['customers', 'jobs', 'invoices', 'tickets', 'sync_runs', 'item_state', 'activity'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy own_workspace on %I using (workspace_id = current_setting(''app.workspace'', true)) with check (workspace_id = current_setting(''app.workspace'', true))', t);
    execute format('grant select, insert, update, delete on %I to ops_app', t);
  end loop;
end $$;
