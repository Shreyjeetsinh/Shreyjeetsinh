import { hostname } from 'node:os';
import { api, parseKeys } from './api.ts';
import { chatModel } from './model.ts';
import { refundAgent, scriptedModel } from './refunds.ts';
import { connect, migrate, Store } from './store.ts';
import { Worker } from './worker.ts';

const need = (k: string) => { const v = process.env[k]; if (!v) { console.error(`${k} is not set`); process.exit(1); } return v; };
const num = (k: string, d: number) => Number(process.env[k] ?? d);
const store = new Store(connect(process.env.PGHOST ? undefined : need('DATABASE_URL'), num('DB_POOL', 10)));
const role = process.argv[2];

if (role === 'migrate') {
  await migrate(store.pool); await store.pool.end();
} else if (role === 'api') {
  const server = api(store, { keys: parseKeys(need('API_KEYS')), agents: ['refunds'], budgetMicros: num('BUDGET_MICROS', 500_000) });
  server.listen(num('PORT', 8080), () => console.log('api ready'));
  process.on('SIGTERM', () => server.close(() => store.pool.end()));
} else if (role === 'worker') {
  const model = process.env.MODEL_URL
    ? chatModel({ url: process.env.MODEL_URL, key: need('MODEL_KEY'), model: need('MODEL_NAME'), inPerM: num('MODEL_IN_PER_M', 0), outPerM: num('MODEL_OUT_PER_M', 0),
        system: 'You handle refund requests. Look up the order, refund it, email the customer, then finish with a short summary.' })
    : scriptedModel(1200, num('THINK_MS', 0));
  const w = new Worker(store, { name: process.env.WORKER_NAME ?? `${hostname()}-${process.pid}`, agents: [refundAgent(need('SERVICES_URL'), model)],
    concurrency: num('CONCURRENCY', 16), leaseMs: num('LEASE_MS', 15_000), limits: { callTimeoutMs: num('CALL_TIMEOUT_MS', 10_000) } }).start();
  console.log('worker ready');
  const stop = async () => { await w.stop(); console.log(JSON.stringify(w.stats)); await store.pool.end(); };
  process.once('SIGTERM', stop); process.once('SIGINT', stop);
} else { console.error('Use: main.ts migrate | api | worker'); process.exit(1); }
