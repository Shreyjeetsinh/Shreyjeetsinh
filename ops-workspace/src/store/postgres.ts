import pg from "pg";
import { limits } from "../core/limits.ts";
import type { Review } from "../core/review.ts";
import type { Activity, Counts, Customer, Gap, ItemState, Job, Performance, Rows, Source, Store, SyncRun, Trace, TraceSet } from "../core/types.ts";

// Dates stay plain YYYY-MM-DD strings, so no time zone can move them by a day.
pg.types.setTypeParser(pg.types.builtins.DATE, (v) => v);
pg.types.setTypeParser(pg.types.builtins.INT8, Number);
pg.types.setTypeParser(pg.types.builtins.TIMESTAMPTZ, (v) => new Date(v).toISOString());

const tables: { [S in Source]: { name: string; columns: [column: string, type: string, field: keyof Rows[S]][] } } = {
  crm: { name: "customers", columns: [["name", "text", "name"], ["renews_on", "date", "renewsOn"], ["contract_value", "int", "contractValue"], ["plan", "text", "plan"]] },
  jobs: {
    name: "jobs",
    columns: [["customer_id", "text", "customerId"], ["ticket_id", "text", "ticketId"], ["kind", "text", "kind"], ["status", "text", "status"], ["booked_for", "date", "bookedFor"], ["finished_on", "date", "finishedOn"], ["engineer", "text", "engineer"], ["value", "int", "value"], ["note", "text", "note"]],
  },
  invoicing: { name: "invoices", columns: [["customer_id", "text", "customerId"], ["job_id", "text", "jobId"], ["status", "text", "status"], ["issued_on", "date", "issuedOn"], ["due_on", "date", "dueOn"], ["amount", "int", "amount"]] },
  support: {
    name: "tickets",
    columns: [["customer_id", "text", "customerId"], ["subject", "text", "subject"], ["priority", "text", "priority"], ["status", "text", "status"], ["opened_on", "date", "openedOn"], ["visit_promised", "date", "visitPromised"]],
  },
};

/** A finished job with no invoice after the grace period. $1 is today. */
const unbilled = `
  from jobs j
  where j.status = 'finished' and j.finished_on <= $1::date - ${limits.unbilledAfterDays}
    and not exists (select 1 from invoices i where i.workspace_id = j.workspace_id and i.job_id = j.id)`;

const firstInvoice = `
  lateral (select * from invoices i where i.workspace_id = j.workspace_id and i.job_id = j.id order by i.issued_on, i.id limit 1) i`;

const customerName = `left join customers c on c.workspace_id = j.workspace_id and c.id = j.customer_id`;

/** Exported so the benchmark times the same query the app runs. */
export const gapsSql = `
  select 'unbilled:' || u.id as key, 'unbilled' as rule, coalesce(c.name, u.customer_id) as customer, $1::date - u.finished_on as days, u.value as amount,
    u.id as left_id, u.finished_on as left_date, null as right_id, null::date as right_date, u.kind as detail
  from (select j.* ${unbilled}) u left join customers c on c.workspace_id = u.workspace_id and c.id = u.customer_id
  union all
  select 'chasing:' || i.id, 'chasing', coalesce(c.name, i.customer_id), $1::date - i.due_on, i.amount, i.id, i.due_on, t.id, t.opened_on, t.subject
  from invoices i
  join lateral (
    select * from tickets t where t.workspace_id = i.workspace_id and t.customer_id = i.customer_id and t.status = 'open' and t.priority = 'urgent'
    order by t.opened_on, t.id limit 1
  ) t on true
  left join customers c on c.workspace_id = i.workspace_id and c.id = i.customer_id
  where i.status = 'sent' and i.due_on < $1::date
  union all
  select 'renewal:' || c.id || ':' || c.renews_on, 'renewal', c.name, c.renews_on - $1::date, c.contract_value, c.id, c.renews_on, b.last_id, b.last_on, b.total::text
  from customers c
  join lateral (
    select count(*) as total, max(j.finished_on) as last_on, (array_agg(j.id order by j.finished_on desc, j.id desc))[1] as last_id
    from jobs j where j.workspace_id = c.workspace_id and j.customer_id = c.id and j.kind = 'breakdown' and j.status = 'finished' and j.finished_on >= $1::date - ${limits.renewalLookbackDays}
  ) b on b.total >= ${limits.renewalBreakdowns}
  where c.renews_on between $1::date and $1::date + ${limits.renewalWithinDays}
  union all
  select 'promised:' || t.id, 'promised', coalesce(c.name, t.customer_id), $1::date - t.visit_promised, null, t.id, t.visit_promised, null, null, t.subject
  from tickets t left join customers c on c.workspace_id = t.workspace_id and c.id = t.customer_id
  where t.status = 'open' and t.visit_promised is not null
    and not exists (select 1 from jobs j where j.workspace_id = t.workspace_id and j.ticket_id = t.id)`;

export class PostgresStore implements Store {
  constructor(private pool: pg.Pool, private workspace: string) {}

  /** Every query runs in a transaction that names its workspace. Row-level security does the rest. */
  async run<T>(work: (db: pg.PoolClient) => Promise<T>): Promise<T> {
    const db = await this.pool.connect();
    try {
      await db.query("begin");
      await db.query("select set_config('app.workspace', $1, true)", [this.workspace]);
      const result = await work(db);
      await db.query("commit");
      return result;
    } catch (e) {
      await db.query("rollback");
      throw e;
    } finally {
      db.release();
    }
  }
  private rows = <T extends pg.QueryResultRow>(sql: string, values: unknown[] = []) => this.run(async (db) => (await db.query<T>(sql, values)).rows);

  /**
   * One statement per batch. A row is replaced only by a newer version of itself,
   * so repeated and late deliveries are harmless, even when two arrive at once.
   */
  async upsert<S extends Source>(source: S, rows: Rows[S][], at: string): Promise<Counts> {
    const { name, columns } = tables[source];
    const all = [["id", "text", "id"], ...columns, ["source_updated_at", "timestamptz", "updatedAt"]] as [string, string, keyof Rows[S]][];
    // If a batch holds two versions of a record, only the newest counts.
    const newest = new Map<string, Rows[S]>();
    for (const row of rows) if (!(Date.parse(newest.get(row.id)?.updatedAt ?? "") >= Date.parse(row.updatedAt))) newest.set(row.id, row);
    const batch = [...newest.values()];
    const list = all.map(([c]) => c).join(", ");
    const sql = `
      with incoming as (
        select * from unnest(${all.map(([, type], i) => `$${i + 3}::${type}[]`).join(", ")}) as t(${list})
      ), before as (
        select k.id, k.source_updated_at from ${name} k join incoming using (id) where k.workspace_id = $1
      ), saved as (
        insert into ${name} as k (workspace_id, synced_at, ${list})
        select $1, $2::timestamptz, ${list} from incoming order by id
        on conflict (workspace_id, id) do update set synced_at = excluded.synced_at, ${all.slice(1).map(([c]) => `${c} = excluded.${c}`).join(", ")}
        where excluded.source_updated_at >= k.source_updated_at
        returning k.id
      )
      select count(*) filter (where b.id is null) as added,
        count(*) filter (where i.source_updated_at > b.source_updated_at) as changed,
        count(*) filter (where i.source_updated_at = b.source_updated_at) as same,
        count(*) filter (where i.source_updated_at < b.source_updated_at) as older
      from incoming i left join before b using (id)`;
    const [counts] = await this.rows<Counts>(sql, [this.workspace, at, ...all.map(([, , field]) => batch.map((row) => row[field]))]);
    return counts!;
  }

  async gaps(today: string): Promise<Gap[]> {
    const rows = await this.rows(`select * from (${gapsSql}) g order by key collate "C"`, [today]);
    return rows.map((r) => ({
      key: r.key, rule: r.rule, customer: r.customer, days: r.days, amount: r.amount, detail: r.detail,
      left: { id: r.left_id, date: r.left_date }, right: r.right_id ? { id: r.right_id, date: r.right_date } : null,
    }));
  }

  performance(today: string): Promise<Performance> {
    return this.run(async (db) => {
      const one = async (sql: string) => (await db.query(sql, [today])).rows[0];
      const median = (back: number) => `
        select percentile_cont(0.5) within group (order by i.issued_on - j.finished_on) as days
        from jobs j join ${firstInvoice} on true
        where j.status = 'finished' and i.issued_on > $1::date - ${30 * back + 30} and i.issued_on <= $1::date - ${30 * back}`;
      const waiting = await one(`select count(*) as count, coalesce(sum(j.value), 0) as amount ${unbilled}`);
      const now = await one(median(0));
      const before = await one(median(1));
      const repeats = await db.query(
        `select c.name as customer, count(*) as breakdowns
         from jobs j join customers c on c.workspace_id = j.workspace_id and c.id = j.customer_id
         where j.kind = 'breakdown' and j.status = 'finished' and j.finished_on >= $1::date - ${limits.repeatLookbackDays}
         group by c.id, c.name having count(*) >= ${limits.repeatBreakdowns} order by 2 desc, c.name collate "C"`, [today]);
      const weeks = await db.query(
        `select w.start::date as start,
           coalesce(sum(j.value) filter (where j.billed), 0) as invoiced, coalesce(sum(j.value) filter (where not j.billed), 0) as waiting,
           count(*) filter (where j.billed) as "invoicedJobs", count(*) filter (where not j.billed) as "waitingJobs"
         from generate_series(date_trunc('week', $1::date::timestamp) - interval '${limits.weeks - 1} weeks', date_trunc('week', $1::date::timestamp), interval '1 week') as w(start)
         left join lateral (
           select j.value, exists (select 1 from invoices i where i.workspace_id = j.workspace_id and i.job_id = j.id) as billed
           from jobs j where j.status = 'finished' and j.finished_on >= w.start::date and j.finished_on < w.start::date + 7
         ) j on true
         group by w.start order by w.start`, [today]);
      return { waiting, daysToInvoice: { now: now.days, before: before.days }, repeats: repeats.rows, weeks: weeks.rows };
    });
  }

  async trace(set: TraceSet, today: string): Promise<Trace[]> {
    const chosen = {
      waiting: `select j.* ${unbilled}`,
      daysToInvoice: `select j.* from jobs j join ${firstInvoice} on true where j.status = 'finished' and i.issued_on > $1::date - 30 and i.issued_on <= $1::date`,
      week: `select j.* from jobs j where j.status = 'finished' and j.finished_on >= $1::date and j.finished_on < $1::date + 7`,
      repeats: `select * from (
          select j.*, count(*) over (partition by j.customer_id) as total from jobs j
          where j.kind = 'breakdown' and j.status = 'finished' and j.finished_on >= $1::date - ${limits.repeatLookbackDays}
        ) r where r.total >= ${limits.repeatBreakdowns}`,
    }[set.of];
    const rows = await this.rows(
      `select j.id, coalesce(c.name, j.customer_id) as customer, j.kind, j.finished_on, j.value, j.source_updated_at, j.synced_at,
         i.id as invoice_id, i.issued_on, i.source_updated_at as invoice_updated_at, i.synced_at as invoice_synced_at
       from (${chosen}) j ${customerName} left join ${firstInvoice} on true
       order by j.finished_on desc, j.id collate "C" desc`, [set.of === "week" ? set.start : today]);
    return rows.map((r) => ({
      id: r.id, customer: r.customer, kind: r.kind, finishedOn: r.finished_on, value: r.value, updatedAt: r.source_updated_at, syncedAt: r.synced_at,
      invoice: r.invoice_id ? { id: r.invoice_id, issuedOn: r.issued_on, updatedAt: r.invoice_updated_at, syncedAt: r.invoice_synced_at } : null,
    }));
  }

  async job(id: string): Promise<Job | null> {
    const [row] = await this.rows<Job>(
      `select id, customer_id as "customerId", ticket_id as "ticketId", kind, status, booked_for as "bookedFor", finished_on as "finishedOn", engineer, value, note, source_updated_at as "updatedAt"
       from jobs where id = $1`, [id]);
    return row ?? null;
  }

  async customer(id: string): Promise<Customer | null> {
    const [row] = await this.rows<Customer>('select id, name, renews_on as "renewsOn", contract_value as "contractValue", plan, source_updated_at as "updatedAt" from customers where id = $1', [id]);
    return row ?? null;
  }

  reviews = async () => (await this.rows<{ body: Review; version: number }>('select body, version from reviews order by job_id collate "C"')).map((r) => ({ ...r.body, version: r.version }));

  saveReview(review: Review, activity: Omit<Activity, "key"> | null) {
    return this.run(async (db) => {
      const body = JSON.stringify(review);
      const saved = review.version === 0
        ? await db.query("insert into reviews (workspace_id, job_id, version, body) values ($1, $2, 1, $3) on conflict do nothing", [this.workspace, review.jobId, body])
        : await db.query("update reviews set version = version + 1, body = $2 where job_id = $1 and version = $3", [review.jobId, body, review.version]);
      if (!saved.rowCount) return false;
      if (activity) await db.query("insert into activity (workspace_id, item_key, at, who, what) values ($1, $2, $3, $4, $5)", [this.workspace, `unbilled:${review.jobId}`, activity.at, activity.who, activity.what]);
      return true;
    });
  }

  async states() {
    const rows = await this.rows<{ item_key: string } & ItemState>("select item_key, owner, done from item_state");
    return new Map(rows.map(({ item_key, owner, done }) => [item_key, { owner, done }]));
  }

  async setState(key: string, state: Partial<ItemState>, activity: Omit<Activity, "key">) {
    await this.run(async (db) => {
      await db.query(
        `insert into item_state as s (workspace_id, item_key, owner, done) values ($1, $2, $3, coalesce($4, false))
         on conflict (workspace_id, item_key) do update set owner = case when $5 then excluded.owner else s.owner end, done = coalesce($4, s.done)`,
        [this.workspace, key, state.owner ?? null, state.done ?? null, "owner" in state]);
      await db.query("insert into activity (workspace_id, item_key, at, who, what) values ($1, $2, $3, $4, $5)", [this.workspace, key, activity.at, activity.who, activity.what]);
    });
  }

  activity = () => this.rows<Activity>("select item_key as key, at, who, what from activity order by id");

  async addRun(r: SyncRun) {
    await this.rows(
      "insert into sync_runs (workspace_id, source, at, ok, attempts, added, changed, same, older, rejected, error) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)",
      [this.workspace, r.source, r.at, r.ok, r.attempts, r.added, r.changed, r.same, r.older, JSON.stringify(r.rejected), r.error]);
  }

  runs = (limit: number) => this.rows<SyncRun>("select source, at, ok, attempts, added, changed, same, older, rejected, error from sync_runs order by id desc limit $1", [limit]);

  async failing() {
    const rows = await this.rows<{ source: Source; ok: boolean }>("select distinct on (source) source, ok from sync_runs order by source, id desc");
    return rows.filter((r) => !r.ok).map((r) => r.source);
  }

  async lastGood() {
    const rows = await this.rows<{ source: Source; at: string }>("select distinct on (source) source, at from sync_runs where ok order by source, id desc");
    return Object.fromEntries(rows.map((r) => [r.source, r.at])) as Partial<Record<Source, string>>;
  }
}
