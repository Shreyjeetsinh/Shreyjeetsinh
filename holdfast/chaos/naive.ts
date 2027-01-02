/**
 * The comparison: the same agent, tools and queue, but the usual retry loop. Progress lives in memory,
 * a failed call is sent again, and a crashed run starts from the top. Nothing is journaled.
 */
import { refundAgent, scriptedModel } from '../src/refunds.ts';
import { connect, Store } from '../src/store.ts';
import { Refused, type Args, type Decision, type Json, type Run, type Step } from '../src/types.ts';

const store = new Store(connect(process.env.DATABASE_URL!)), name = process.env.WORKER_NAME!;
const leaseMs = Number(process.env.LEASE_MS), limit = Number(process.env.CONCURRENCY), agent = refundAgent(process.env.SERVICES_URL!, scriptedModel(1200, Number(process.env.THINK_MS ?? 0)));
const pause = (ms: number) => new Promise(ok => setTimeout(ok, ms));
let active = 0;

async function work(run: Run) {
  const steps: Step[] = [], add = (kind: Step['kind'], n: string, request: Args, result: Json) => steps.push({ seq: steps.length, kind, name: n, state: 'done', request, result, tries: 1, failures: 0, worker: name, started_at: new Date(), finished_at: new Date() });
  const beat = setInterval(() => store.renew(run, leaseMs).catch(() => {}), leaseMs / 3);
  try {
    for (;;) {
      const { decision: d } = await agent.model.next({ run, steps, tools: agent.tools, signal: new AbortController().signal });
      add('model', 'decide', {}, d as unknown as Json);
      if (d.type === 'final') return await store.finish(run, { output: d.output });
      const tool = agent.tools.find(t => t.name === (d as Extract<Decision, { type: 'call' }>).tool)!;
      for (let i = 1; ; i++) {
        try { add('tool', tool.name, d.args, await tool.call(d.args, { key: crypto.randomUUID(), tenant: run.tenant, signal: AbortSignal.timeout(leaseMs * 0.8) })); break; }
        catch (e) { if (e instanceof Refused) { add('tool', tool.name, d.args, { error: e.message }); break; } await pause(100 * 2 ** Math.min(i, 5)); }
      }
    }
  } catch { /* the lease runs out and someone starts it again */ } finally { clearInterval(beat); active--; }
}
for (;;) {
  const got = active < limit ? await store.claim(name, limit - active, leaseMs).catch(() => []) : [];
  for (const r of got) { active++; void work(r); }
  await pause(got.length ? 5 : 50);
}
