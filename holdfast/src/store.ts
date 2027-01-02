import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';
import { LostLease, type Args, type Json, type Run, type Step } from './types.ts';

export type Owned = { id: string; fence: string };

/** Without a URL, the usual PGHOST, PGUSER and PGPASSWORD settings are used. */
export function connect(url: string | undefined, max = 10) {
  const pool = new pg.Pool({ ...(url && { connectionString: url }), max, connectionTimeoutMillis: 5000, keepAlive: true });
  pool.on('error', () => {}); // an idle connection died; the next query opens a new one
  return pool;
}

export async function migrate(pool: pg.Pool) {
  const dir = new URL('../db/', import.meta.url);
  const c = await pool.connect();
  try {
    await c.query('select pg_advisory_lock(7201)'); // two deploys may start at once
    await c.query('create table if not exists migrations (name text primary key, at timestamptz not null default now())');
    for (const name of (await readdir(dir)).filter(f => f.endsWith('.sql')).sort()) {
      if ((await c.query('select 1 from migrations where name = $1', [name])).rowCount) continue;
      await c.query('begin');
      try {
        await c.query(await readFile(new URL(name, dir), 'utf8'));
        await c.query('insert into migrations (name) values ($1)', [name]);
        await c.query('commit');
      } catch (e) { await c.query('rollback'); throw e; }
    }
  } finally { c.release(true); } // closing the connection also drops the lock
}

/** Every write below that changes a run starts here: no matching fence, no write. */
const OWN = `with own as (select id from runs where id = $1 and fence = $2 and status = 'running' for update)`;

export class Store {
  pool: pg.Pool;
  constructor(pool: pg.Pool) { this.pool = pool; }

  async create(r: { tenant: string; agent: string; input: Args; budgetMicros: number; requestKey?: string }): Promise<Run> {
    const q = `insert into runs (tenant, agent, input, budget_micros, request_key) values ($1,$2,$3,$4,$5)
               on conflict (tenant, request_key) do nothing returning *`;
    const made = await this.pool.query(q, [r.tenant, r.agent, r.input, r.budgetMicros, r.requestKey ?? null]);
    return made.rows[0] ?? (await this.pool.query('select * from runs where tenant = $1 and request_key = $2', [r.tenant, r.requestKey])).rows[0];
  }

  /** Takes runs that are ready, or whose worker stopped renewing its lease. */
  async claim(worker: string, limit: number, leaseMs: number): Promise<Run[]> {
    const q = `with expired as (
        select id from runs where status = 'running' and lease_until < now() order by lease_until limit $2 for update skip locked),
      ready as (
        select id from runs where status = 'queued' and wake_at <= now() order by wake_at limit $2 for update skip locked),
      pick as (select id from expired union all select id from ready limit $2)
      update runs r set status = 'running', worker = $1, fence = fence + 1, lease_until = now() + $3 * interval '1 ms'
      from pick where r.id = pick.id returning r.*`;
    return (await this.pool.query({ name: 'claim', text: q, values: [worker, limit, leaseMs] })).rows;
  }

  async #owned(name: string, text: string, values: unknown[]) {
    const r = await this.pool.query({ name, text: `${OWN} ${text}`, values });
    if (!r.rowCount) throw new LostLease();
  }

  renew(o: Owned, leaseMs: number) {
    return this.#owned('renew', `update runs set lease_until = now() + $3 * interval '1 ms' from own where runs.id = own.id`, [o.id, o.fence, leaseMs]);
  }
  steps(id: string): Promise<Step[]> {
    return this.pool.query({ name: 'steps', text: 'select * from steps where run_id = $1 order by seq', values: [id] }).then(r => r.rows);
  }
  modelStep(o: Owned, s: { seq: number; worker: string; decision: Json; costMicros: number; startedAt: Date }) {
    return this.#owned('model', `, paid as (update runs set spent_micros = spent_micros + $5 from own where runs.id = own.id)
      insert into steps (run_id, seq, kind, name, state, request, result, cost_micros, worker, started_at, finished_at)
      select id, $3, 'model', 'decide', 'done', '{}', $4, $5, $6, $7, clock_timestamp() from own`,
      [o.id, o.fence, s.seq, JSON.stringify(s.decision), s.costMicros, s.worker, s.startedAt]);
  }
  intend(o: Owned, s: { seq: number; name: string; args: Args; worker: string }) {
    return this.#owned('intend', `insert into steps (run_id, seq, kind, name, state, request, worker, tries)
      select id, $3, 'tool', $4, 'intended', $5, $6, 1 from own`, [o.id, o.fence, s.seq, s.name, s.args, s.worker]);
  }
  retrying(o: Owned, seq: number, worker: string) {
    return this.#owned('retrying', `update steps set tries = tries + 1, worker = $4 from own where run_id = own.id and seq = $3`, [o.id, o.fence, seq, worker]);
  }
  toolDone(o: Owned, seq: number, result: Json) {
    return this.#owned('tooldone', `update steps set state = 'done', result = $4, finished_at = clock_timestamp()
      from own where run_id = own.id and seq = $3 and state = 'intended'`, [o.id, o.fence, seq, JSON.stringify(result)]);
  }
  /** A call that never went out because a rule or a check stopped it. */
  toolBlocked(o: Owned, s: { seq: number; name: string; args: Args; worker: string; error: string }) {
    return this.#owned('blocked', `insert into steps (run_id, seq, kind, name, state, request, result, worker, finished_at)
      select id, $3, 'tool', $4, 'done', $5, $6, $7, clock_timestamp() from own`,
      [o.id, o.fence, s.seq, s.name, s.args, JSON.stringify({ error: s.error }), s.worker]);
  }
  ask(o: Owned, s: { seq: number; name: string; request: Args; worker: string }) {
    return this.#owned('ask', `, parked as (update runs set status = 'waiting', lease_until = null from own where runs.id = own.id)
      insert into steps (run_id, seq, kind, name, state, request, worker) select id, $3, 'approval', $4, 'waiting', $5, $6 from own`,
      [o.id, o.fence, s.seq, s.name, s.request, s.worker]);
  }
  /** The service failed or went silent: count it and come back later. */
  failed(o: Owned, seq: number, ms: number) {
    return this.#owned('failed', `, noted as (update steps set failures = failures + 1 from own where run_id = own.id and seq = $3)
      update runs set status = 'queued', lease_until = null, wake_at = now() + $4 * interval '1 ms' from own where runs.id = own.id`, [o.id, o.fence, seq, ms]);
  }
  sleep(o: Owned, ms: number) {
    return this.#owned('sleep', `update runs set status = 'queued', lease_until = null, wake_at = now() + $3 * interval '1 ms' from own where runs.id = own.id`, [o.id, o.fence, ms]);
  }
  finish(o: Owned, r: { output?: Json; error?: string }) {
    return this.#owned('finish', `update runs set status = $3, output = $4, error = $5, lease_until = null, finished_at = clock_timestamp()
      from own where runs.id = own.id`, [o.id, o.fence, r.error ? 'failed' : 'done', JSON.stringify(r.output ?? null), r.error ?? null]);
  }

  /** A person answers. Returns false if it was already answered, or belongs to another tenant. */
  async decide(d: { tenant: string; id: string; seq: number; answer: Args }): Promise<boolean> {
    const r = await this.pool.query(`with r as (select id from runs where id = $1 and tenant = $2 and status = 'waiting' for update),
      s as (update steps set state = 'done', result = $4, finished_at = clock_timestamp() from r
            where run_id = r.id and seq = $3 and state = 'waiting' returning run_id)
      update runs set status = 'queued', wake_at = now() from s where runs.id = s.run_id`, [d.id, d.tenant, d.seq, JSON.stringify(d.answer)]);
    return r.rowCount === 1;
  }
  async get(tenant: string, id: string) {
    const run = (await this.pool.query('select * from runs where id = $1 and tenant = $2', [id, tenant])).rows[0] as Run | undefined;
    return run && { run, steps: await this.steps(id) };
  }
  list(tenant: string, limit = 50): Promise<Run[]> {
    return this.pool.query('select * from runs where tenant = $1 order by created_at desc limit $2', [tenant, limit]).then(r => r.rows);
  }
  async health() {
    const r = await this.pool.query(`select count(*) filter (where status='queued' and wake_at <= now())::int as ready,
      count(*) filter (where status='running')::int as running, count(*) filter (where status='waiting')::int as waiting,
      count(*) filter (where status='running' and lease_until < now())::int as orphaned,
      coalesce(extract(epoch from now() - min(wake_at) filter (where status='queued' and wake_at <= now())), 0)::float as oldest_ready_seconds
      from runs where status in ('queued','running','waiting')`);
    return r.rows[0] as { ready: number; running: number; waiting: number; orphaned: number; oldest_ready_seconds: number };
  }
}
