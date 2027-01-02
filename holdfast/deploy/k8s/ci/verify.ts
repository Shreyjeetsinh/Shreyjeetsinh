/** Sends refunds to the cluster, force-deletes worker pods and rolls the deployment while they run, then checks the shop's ledger. */
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { ASK_ABOVE } from '../../../src/refunds.ts';
import { priceOf } from '../../../chaos/services.ts';

const N = Number(process.env.RUNS ?? 400), k = (...a: string[]) => execFileSync('kubectl', ['-n', 'holdfast', ...a], { encoding: 'utf8' });
const pause = (ms: number) => new Promise(ok => setTimeout(ok, ms));
const forward = (what: string, ports: string) => { const go = () => { const p = spawn('kubectl', ['-n', 'holdfast', 'port-forward', what, ports], { stdio: 'ignore' }); p.on('exit', () => setTimeout(go, 500).unref()); p.unref(); }; go(); };
forward('svc/holdfast-api', '18080:80'); forward('pod/shop', '19090:9090');
const api = async (path: string, init: RequestInit = {}) => {
  for (let i = 0; ; i++) {
    try { const r = await fetch(`http://127.0.0.1:18080${path}`, { ...init, headers: { authorization: 'Bearer ci-key-not-a-secret', ...init.headers } }); if (r.ok) return await r.json() as any; throw new Error(`${r.status}`); }
    catch (e) { if (i > 40) throw e; await pause(500); }
  }
};
await api('/readyz');
const orders = Array.from({ length: N * 2 }, (_, i) => `A${i + 1}`).filter(o => priceOf(o) <= ASK_ABOVE).slice(0, N), ids: string[] = [], t = performance.now();
for (let i = 0; i < N; i += 20) ids.push(...await Promise.all(orders.slice(i, i + 20).map(o => api('/runs', { method: 'POST', headers: { 'idempotency-key': o }, body: JSON.stringify({ agent: 'refunds', input: { order: o } }) }).then(r => r.id as string))));
let deleted = 0, rolls = 0, left = ids;
const status = async () => { const out: string[] = []; for (let i = 0; i < left.length; i += 20) { const part = left.slice(i, i + 20); (await Promise.all(part.map(id => api(`/runs/${id}`)))).forEach((r, j) => { if (!['done', 'failed'].includes(r.run.status)) out.push(part[j]!); else if (r.run.status === 'failed') failed.push(r.run.error); }); } return out; };
const failed: string[] = [];
for (let i = 0; left.length && performance.now() - t < 300_000; i++) {
  const pods = k('get', 'pods', '-l', 'part=worker', '--field-selector=status.phase=Running', '-o', 'name').trim().split('\n').filter(Boolean);
  if (i === 2) { k('rollout', 'restart', 'deployment/holdfast-worker'); rolls++; }
  else if (pods.length && deleted < 12) { k('delete', pods[Math.floor(Math.random() * pods.length)]!, '--force', '--grace-period=0'); deleted++; }
  await pause(1500); left = await status();
}
const ledger = await (await fetch('http://127.0.0.1:19090/ledger')).json() as { refunds: { order: string }[]; emails: { order: string }[] };
const extra = (l: { order: string }[]) => l.length - new Set(l.map(x => x.order)).size, missing = (l: { order: string }[]) => orders.filter(o => !l.some(x => x.order === o)).length;
const report = { runs: N, seconds: Math.round((performance.now() - t) / 1000), podsForceDeleted: deleted, rollingRestarts: rolls, unfinished: left.length, failed: failed.length,
  refundedTwice: extra(ledger.refunds), refundMissing: missing(ledger.refunds), emailedTwice: extra(ledger.emails), emailMissing: missing(ledger.emails) };
console.log(JSON.stringify(report, null, 1), failed);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Kubernetes crash test\n\n| | |\n| --- | --- |\n${Object.entries(report).map(([a, b]) => `| ${a} | ${b} |`).join('\n')}\n`);
process.exit(report.unfinished + report.failed + report.refundedTwice + report.refundMissing + report.emailedTwice + report.emailMissing || deleted < 3 ? 1 : 0);
