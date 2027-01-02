/**
 * Starts worker processes, kills and freezes them at random, crashes the database, and then
 * checks what really happened at the payment and mail services.
 *   DATABASE_URL=... node chaos/run.ts [--runs 2000] [--mode holdfast|naive] [--db-container NAME]
 */
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { parseArgs, promisify } from 'node:util';
import { ASK_ABOVE } from '../src/refunds.ts';
import { connect, migrate, Store } from '../src/store.ts';
import { priceOf, services } from './services.ts';

const { values: a } = parseArgs({ options: { runs: { type: 'string', default: '2000' }, mode: { type: 'string', default: 'holdfast' }, workers: { type: 'string', default: '6' },
  'kill-every': { type: 'string', default: '220' }, 'db-container': { type: 'string' }, 'db-crashes': { type: 'string', default: '3' }, limit: { type: 'string', default: '240' }, freeze: { type: 'string', default: '0.12' }, out: { type: 'string' } } });
const url = process.env.DATABASE_URL!, N = Number(a.runs), leaseMs = 1500, naive = a.mode === 'naive';
const pause = (ms: number) => new Promise(ok => setTimeout(ok, ms)), pick = <T>(l: T[]) => l[Math.floor(Math.random() * l.length)];

const store = new Store(connect(url, 4));
await migrate(store.pool);
await store.pool.query('truncate runs cascade');
const svc = services({ failBefore: 0.03, failAfter: 0.03, maxDelayMs: 40 });
await new Promise<void>(ok => svc.server.listen(0, '127.0.0.1', ok));
const env = { ...process.env, DATABASE_URL: url, SERVICES_URL: `http://127.0.0.1:${(svc.server.address() as AddressInfo).port}`, LEASE_MS: String(leaseMs), CALL_TIMEOUT_MS: '1000', CONCURRENCY: '8', THINK_MS: '60', DB_POOL: '4' };
// The plain loop has no approvals, so it only gets orders that don't need one.
const orders = Array.from({ length: N * 2 }, (_, i) => `A${i + 1}`).filter(o => !naive || priceOf(o) <= ASK_ABOVE).slice(0, N);
await store.pool.query(`insert into runs (tenant, agent, input, budget_micros) select 'shop', 'refunds', jsonb_build_object('order', o), 1000000 from unnest($1::text[]) o`, [orders]);

type W = { name: string; p: ChildProcess; born: number; lane: number; frozen?: boolean };
const t0 = performance.now(), now = () => Math.round(performance.now() - t0), lives: { lane: number; name: string; from: number; to: number; end: string }[] = [], frozen: { lane: number; name: string; from: number; to: number }[] = [], crashes: { from: number; to: number }[] = [];
let n = 0, stopping = false, kills = 0;
const workers: W[] = [];
const start = (lane: number) => {
  const name = `w${++n}`;
  const p = spawn(process.execPath, [new URL(naive ? './naive.ts' : '../src/main.ts', import.meta.url).pathname, 'worker'], { env: { ...env, WORKER_NAME: name }, stdio: 'ignore' });
  const w: W = { name, p, born: now(), lane };
  workers[lane] = w;
  p.on('exit', () => { lives.push({ lane, name, from: w.born, to: now(), end: stopping ? 'end' : 'kill' }); if (!stopping) start(lane); });
};
for (let i = 0; i < Number(a.workers); i++) start(i);

const chaos = (async () => {
  while (!stopping) {
    await pause(Number(a['kill-every']) * (0.5 + Math.random()));
    const w = pick(workers.filter(w => !w.frozen && now() - w.born > 900));
    if (!w || stopping) continue;
    if (Math.random() < Number(a.freeze)) { // frozen for longer than its lease, then woken up still believing it owns its runs
      w.frozen = true; const from = now(); w.p.kill('SIGSTOP');
      setTimeout(() => { w.p.kill('SIGCONT'); w.frozen = false; frozen.push({ lane: w.lane, name: w.name, from, to: now() }); }, leaseMs * 1.6);
    } else { kills++; w.p.kill('SIGKILL'); }
  }
})();
const sh = promisify(execFile), box = a['db-container'];
const dbChaos = (async () => {
  for (let i = 0; box && i < Number(a['db-crashes']); i++) {
    await pause(7000); if (stopping) return;
    const from = now(); await sh('docker', ['kill', '-s', 'KILL', box]); await pause(700); await sh('docker', ['start', box]);
    while (!await store.pool.query('select 1').then(() => true, () => false)) await pause(100);
    crashes.push({ from, to: now() });
  }
})();

// A person who approves large refunds and turns down every fifth one.
const turnedDown = new Set<string>(); let approved = 0, asked = 0, open = N;
while (open && now() < Number(a.limit) * 1000) {
  await pause(250);
  try {
    const w = await store.pool.query(`select r.id, r.input->>'order' as o, s.seq from runs r join steps s on s.run_id = r.id and s.state = 'waiting' where r.status = 'waiting'`);
    for (const r of w.rows) { const yes = Number(r.o.slice(1)) % 5 !== 0; if (await store.decide({ tenant: 'shop', id: r.id, seq: r.seq, answer: { approved: yes, by: 'chaos' } })) { asked++; if (yes) approved++; else turnedDown.add(r.o); } }
    open = (await store.pool.query(`select count(*)::int c from runs where status not in ('done','failed')`)).rows[0].c;
  } catch { /* the database is down on purpose */ }
}
stopping = true; const seconds = now() / 1000;
await chaos; await dbChaos;
for (const w of workers) { w.p.kill('SIGCONT'); w.p.kill('SIGKILL'); }
await pause(500); // lets the shop finish what was already on its way

const count = (l: { order: string }[]) => { const m = new Map<string, number>(); for (const x of l) m.set(x.order, (m.get(x.order) ?? 0) + 1); return m; };
const refunds = count(svc.refunds), emails = count(svc.emails), db = (await store.pool.query(`select status, count(*)::int c from runs group by 1`)).rows, more = (m: Map<string, number>) => [...m.values()].filter(v => v > 1).length;
const j = (await store.pool.query(`select count(*)::int steps, coalesce(sum(tries - 1) filter (where kind='tool' and tries > 1), 0)::int resent from steps`)).rows[0];
const moved = (await store.pool.query('select count(*)::int c, max(fence)::int m from runs where fence > 1')).rows[0];
// Known limit: a worker frozen in the instant between its last check and the network sends when it wakes. The payment
// service's key covers that. A mail service with no such key can't, so those doubles are counted on their own.
const thawed = new Set(frozen.map(f => f.name)), twice = [...emails].filter(([, c]) => c > 1).map(([o]) => o);
const fromThawed = twice.filter(o => svc.emails.some(e => e.order === o && thawed.has(e.by ?? ''))).length;
const expected = orders.filter(o => !turnedDown.has(o));
const report = {
  mode: a.mode, runs: N, seconds: Math.round(seconds), workerKills: kills, workerFreezes: frozen.length, databaseCrashes: crashes.length, ...svc.stats,
  finished: db.find(r => r.status === 'done')?.c ?? 0, failed: db.find(r => r.status === 'failed')?.c ?? 0, unfinished: open,
  askedAPerson: asked, turnedDown: turnedDown.size,
  refundedTwice: more(refunds), refundMissing: expected.filter(o => !refunds.has(o)).length, refundedAfterNo: [...turnedDown].filter(o => refunds.has(o)).length,
  wrongAmount: svc.refunds.filter(r => r.cents !== priceOf(r.order)).length, emailedTwice: twice.length, emailedTwiceByAFrozenWorker: fromThawed, emailMissing: orders.filter(o => !emails.has(o)).length,
  extraRefundCents: svc.refunds.reduce((s, r) => s + r.cents, 0) - [...refunds.keys()].reduce((s, o) => s + priceOf(o), 0),
  runsPickedUpAgain: moved.c, mostHandovers: moved.m, journaledSteps: j.steps, callsSentAgain: j.resent,
};
console.log(JSON.stringify(report, null, 1));
if (a.out) {
  mkdirSync(new URL('../out/', import.meta.url), { recursive: true });
  const trail = naive ? [] : (await store.pool.query(`select run_id, seq, kind, name, worker, extract(epoch from started_at)*1000 as s, extract(epoch from finished_at)*1000 as f from steps order by 1, 2`)).rows;
  writeFileSync(new URL(`../out/${a.out}.json`, import.meta.url), JSON.stringify({ report, t0: performance.timeOrigin + t0, lives, frozen, crashes, trail }));
}
const bad = report.unfinished + report.failed + report.refundedTwice + report.refundMissing + report.refundedAfterNo + report.wrongAmount + (twice.length - fromThawed) + report.emailMissing;
svc.server.closeAllConnections(); svc.server.close(); process.exit(!naive && bad ? 1 : 0);
