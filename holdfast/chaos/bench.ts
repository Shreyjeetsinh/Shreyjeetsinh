/** How fast the journal is. The model and the services answer at once, so what's left is Holdfast and PostgreSQL. */
import { refundAgent, scriptedModel } from '../src/refunds.ts';
import { connect, migrate, Store } from '../src/store.ts';
import type { Json } from '../src/types.ts';
import { Worker } from '../src/worker.ts';
import { priceOf } from './services.ts';

const N = Number(process.argv[2] ?? 5000), store = new Store(connect(process.env.DATABASE_URL!, 24));
await migrate(store.pool);
await store.pool.query(`delete from runs where tenant = 'bench'`);
const agent = refundAgent('http://unused', scriptedModel(1));
agent.tools.forEach(t => { t.call = async (a): Promise<Json> => t.name === 'get_order' ? { order: a.order!, cents: Math.min(priceOf(a.order as string), 20_000) } : { id: 'x' }; t.find = async () => undefined; });
const took: number[] = [];
for (const k of ['modelStep', 'intend', 'toolDone', 'finish'] as const) {
  const real = (store[k] as (...a: unknown[]) => Promise<void>).bind(store);
  (store as any)[k] = async (...a: unknown[]) => { const t = performance.now(); await real(...a); took.push(performance.now() - t); };
}
async function go(concurrency: number, n: number) {
  await store.pool.query(`insert into runs (tenant, agent, input, budget_micros) select 'bench', 'refunds', jsonb_build_object('order', 'A' || g), 1000000 from generate_series(1, $1::int) g`, [n]);
  took.length = 0;
  const t = performance.now(), w = new Worker(store, { name: 'bench', agents: [agent], concurrency, leaseMs: 15_000, pollMs: 2 }).start();
  while (w.stats.done < n) await new Promise(ok => setTimeout(ok, 5));
  const s = (performance.now() - t) / 1000; await w.stop(); took.sort((a, b) => a - b);
  const q = (p: number) => +took[Math.floor(took.length * p)]!.toFixed(2);
  return { concurrency, runs: n, runsPerSecond: Math.round(n / s), writesPerSecond: Math.round(took.length / s), writeP50ms: q(.5), writeP95ms: q(.95), writeP99ms: q(.99) };
}
await go(8, 500); // warm up
console.log(JSON.stringify([await go(1, Math.ceil(N / 10)), await go(16, N)], null, 1));
await store.pool.end();
