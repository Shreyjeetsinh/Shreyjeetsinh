import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, test } from 'node:test';
import { priceOf, services } from '../chaos/services.ts';
import { refundAgent, refundPolicy, scriptedModel } from '../src/refunds.ts';
import { migrate } from '../src/store.ts';
import type { Args, Json, Run, Step } from '../src/types.ts';
import { Worker } from '../src/worker.ts';
import { freshStore, pause } from './helpers.ts';

const store = await freshStore('worker');
const svc = services({ failBefore: 0.1, failAfter: 0.1, maxDelayMs: 5 });
await new Promise<void>(ok => svc.server.listen(0, '127.0.0.1', ok));
after(() => { svc.server.closeAllConnections(); svc.server.close(); });
const agents = [refundAgent(`http://127.0.0.1:${(svc.server.address() as AddressInfo).port}`, scriptedModel(1, 1))];
const add = (order: string, agent = 'refunds') => store.create({ tenant: 't', agent, input: { order }, budgetMicros: 1e6 });
const until = async (ok: () => Promise<boolean>) => { for (let i = 0; i < 400; i++) { if (await ok()) return; await pause(25); } assert.fail('took too long'); };
const limits = { backoffMs: 5, maxFailures: 20 };

test('three workers share the queue and each order is refunded once', async () => {
  const ids = await Promise.all(Array.from({ length: 40 }, (_, i) => add(`A${i * 8 + 1}`)));
  const ws = [1, 2, 3].map(i => new Worker(store, { name: `w${i}`, agents, concurrency: 4, leaseMs: 5000, pollMs: 5, limits }).start());
  await until(async () => (await store.list('t', 100)).every(r => r.status === 'done'));
  await Promise.all(ws.map(w => w.stop()));
  assert.equal(new Set(svc.refunds.map(r => r.order)).size, ids.length);
  assert.equal(svc.refunds.length, ids.length);
  assert.equal(svc.emails.length, ids.length);
  assert.ok(svc.refunds.every(r => r.cents === priceOf(r.order)));
  assert.equal((await store.health()).running, 0);
});

test('stopping lets current runs finish and takes no new ones', async () => {
  const calm = services({ failBefore: 0, failAfter: 0, maxDelayMs: 5 }); // no random failures, so the run can't go back to the queue
  await new Promise<void>(ok => calm.server.listen(0, '127.0.0.1', ok));
  const steady = [refundAgent(`http://127.0.0.1:${(calm.server.address() as AddressInfo).port}`, scriptedModel(1, 1))];
  const { id } = await add('A9001'); const w = new Worker(store, { name: 'w', agents: steady, concurrency: 1, leaseMs: 5000, pollMs: 5, limits }).start();
  await until(async () => w.stats.claimed > 0);
  await w.stop(); await add('A9009'); await pause(50);
  assert.equal(w.active.size, 0);
  assert.equal((await store.get('t', id))!.run.status, 'done');
  const h = await store.health(); assert.equal(h.ready + h.running, 1, 'only the run added after stopping is left');
  calm.server.closeAllConnections(); calm.server.close();
});

test('an unknown agent fails, and no call may outlive the lease', async () => {
  const { id } = await add('A1', 'ghost');
  const w = new Worker(store, { name: 'w', agents, concurrency: 8, leaseMs: 300, pollMs: 5, limits }).start();
  assert.ok(w.limits.callTimeoutMs < 300, 'a call may not outlive the lease');
  await until(async () => (await store.get('t', id))!.run.status === 'failed');
  await w.stop();
});

test('migrating twice, at the same time, is harmless', async () => { await Promise.all([migrate(store.pool), migrate(store.pool)]); });

test('the rules hold whatever the model asks for', () => {
  const run = { input: { order: 'A1' } } as unknown as Run;
  const step = (name: string, request: Args, result: Json) => ({ kind: 'tool', state: 'done', name, request, result }) as Step;
  const seen = [step('get_order', { order: 'A1' }, { order: 'A1', cents: 30_000 })];
  const ask = (args: Args, steps: Step[], tool = 'refund') => refundPolicy({ tool, args }, run, steps).verdict;
  assert.equal(ask({ order: 'A2', cents: 1 }, seen), 'deny', 'someone else\'s order');
  assert.equal(ask({ order: 'A2' }, seen, 'send_email'), 'deny');
  assert.equal(ask({ order: 'A1', cents: 1 }, []), 'deny', 'before looking it up');
  assert.equal(ask({ order: 'A1', cents: 30_001 }, seen), 'deny', 'more than was paid');
  assert.equal(ask({ order: 'A1', cents: 10_001 }, [...seen, step('refund', { order: 'A1', cents: 20_000 }, { id: 're_1' })]), 'deny', 'more than was paid, in two goes');
  assert.equal(ask({ order: 'A1', cents: 20_001 }, seen), 'ask');
  assert.equal(ask({ order: 'A1', cents: 20_000 }, seen), 'allow');
  const [, refund] = agents[0]!.tools;
  for (const cents of [-5, 0, 1.5, '100', null]) assert.throws(() => refund!.check({ order: 'A1', cents }));
});
