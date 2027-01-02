import { after } from 'node:test';
import pg from 'pg';
import { connect, migrate, Store } from '../src/store.ts';
import type { Agent, Decision, Json, Model, Run, Step, Tool } from '../src/types.ts';
import { drive, LIMITS } from '../src/engine.ts';

const base = process.env.TEST_DATABASE_URL;
if (!base) throw new Error('Set TEST_DATABASE_URL to a PostgreSQL server where these tests may create a database.');

/** Each test file gets its own database, dropped afterwards. */
export async function freshStore(name: string) {
  const db = `hf_${name}_${process.pid}`, admin = new pg.Client({ connectionString: base });
  await admin.connect(); await admin.query(`create database ${db}`);
  const u = new URL(base!); u.pathname = `/${db}`;
  const store = new Store(connect(u.href, 8));
  await migrate(store.pool);
  after(async () => { await store.pool.end(); await admin.query(`drop database ${db} with (force)`); await admin.end(); });
  return store;
}
/** Plays a fixed list of decisions, one for each model turn in the journal. */
export const script = (list: Decision[]): Model & { calls: number } => {
  const m = { calls: 0, async next({ steps }: { steps: Step[] }) { m.calls++; return { decision: list[steps.filter(s => s.kind === 'model').length]!, costMicros: 100 }; } };
  return m;
};
export const say = (output: Json): Decision => ({ type: 'final', output });
export const use = (tool: string, args = {}): Decision => ({ type: 'call', tool, args });
export const tool = (t: Partial<Tool> & Pick<Tool, 'call'>): Tool => ({ name: 'act', description: '', parameters: {}, recovery: 'retry', check: () => {}, ...t });
export const agent = (model: Model, tools: Tool[], more: Partial<Agent> = {}): Agent => ({ name: 'a', model, tools, policy: () => ({ verdict: 'allow' }), maxSteps: 20, ...more });
export const begin = async (store: Store, worker = 'w1', leaseMs = 60_000) => (await store.claim(worker, 1, leaseMs))[0]!;
export const go = (store: Store, a: Agent, run: Run, stillMine = () => true, maxFailures = LIMITS.maxFailures) =>
  drive({ store, agent: a, run, worker: 'w1', signal: new AbortController().signal, stillMine, limits: { callTimeoutMs: 500, maxFailures, maxCrashes: 4, backoffMs: 1 } });
export const pause = (ms: number) => new Promise(ok => setTimeout(ok, ms));
