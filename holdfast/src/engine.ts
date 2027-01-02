import type { Store } from './store.ts';
import { LostLease, Refused, type Agent, type Args, type Decision, type Json, type Run, type Step, type Tool } from './types.ts';

/** maxFailures counts what the service did. maxCrashes counts workers that died during one call, in case the call is what kills them. */
export type Limits = { callTimeoutMs: number; maxFailures: number; maxCrashes: number; backoffMs: number };
export const LIMITS: Limits = { callTimeoutMs: 10_000, maxFailures: 8, maxCrashes: 25, backoffMs: 100 };

type Ctx = { store: Store; agent: Agent; run: Run; worker: string; signal: AbortSignal; stillMine: () => boolean; limits: Limits };

/** The same run and step always give the same key, whichever worker sends it. */
export const keyFor = (run: Run, seq: number) => `${run.id}:${seq}`;

/** Drives a run until it finishes, needs a person, or has to wait. All memory is in the journal, so any worker can pick it up. */
export async function drive(c: Ctx): Promise<'done' | 'failed' | 'waiting' | 'sleeping'> {
  const { store, agent, run, worker } = c;
  const steps = await store.steps(run.id);
  let spent = Number(run.spent_micros);

  for (;;) {
    const last = steps.at(-1);

    // 1. A call was sent, or about to be, and nobody wrote down what happened.
    if (last?.kind === 'tool' && last.state === 'intended') {
      const r = await settle(c, last, steps);
      if (r !== 'settled') return r;
      continue;
    }

    // 2. The model has chosen and its choice hasn't been carried out yet.
    const pending = pendingCall(steps);
    if (pending) {
      const seq = steps.length, { tool: name, args } = pending.call;
      const tool = agent.tools.find(t => t.name === name);
      const block = async (error: string) => {
        await store.toolBlocked(run, { seq, name, args, worker, error });
        steps.push(local(seq, 'tool', name, 'done', args, { error }, worker));
      };
      if (!tool) { await block(`There is no tool called ${name}.`); continue; }
      try { tool.check(args); } catch (e) { await block((e as Error).message); continue; }
      if (pending.answer === 'no') { await block('A person turned this down.'); continue; }
      if (pending.answer !== 'yes') {
        const v = agent.policy({ tool: name, args }, run, steps);
        if (v.verdict === 'deny') { await block(v.why); continue; }
        if (v.verdict === 'ask') {
          await store.ask(run, { seq, name, request: { why: v.why, args, about: 'approve' }, worker });
          return 'waiting';
        }
      }
      await store.intend(run, { seq, name, args, worker });
      const s = local(seq, 'tool', name, 'intended', args, null, worker);
      steps.push(s);
      const r = await send(c, tool, s);
      if (r !== 'settled') return r;
      continue;
    }

    // 3. It's the model's turn.
    if (steps.length >= agent.maxSteps) { await store.finish(run, { error: `Stopped after ${agent.maxSteps} steps.` }); return 'failed'; }
    if (spent >= Number(run.budget_micros)) { await store.finish(run, { error: 'The budget for this run is used up.' }); return 'failed'; }
    const startedAt = new Date();
    let out: { decision: Decision; costMicros: number };
    try {
      out = await agent.model.next({ run, steps, tools: agent.tools, signal: withTimeout(c) });
    } catch (e) {
      if (!c.stillMine()) throw new LostLease();
      if (e instanceof Refused) { await store.finish(run, { error: e.message }); return 'failed'; }
      await store.sleep(run, c.limits.backoffMs * 5);
      return 'sleeping';
    }
    await store.modelStep(run, { seq: steps.length, worker, decision: out.decision as unknown as Json, costMicros: out.costMicros, startedAt });
    spent += out.costMicros;
    steps.push(local(steps.length, 'model', 'decide', 'done', {}, out.decision as unknown as Json, worker));
    if (out.decision.type === 'final') { await store.finish(run, { output: out.decision.output }); return 'done'; }
  }
}

/** Finds the model's latest call if it hasn't been carried out, with a person's answer if there is one. */
function pendingCall(steps: Step[]) {
  const last = steps.at(-1);
  const at = last?.kind === 'approval' && last.request.about === 'approve' ? steps.at(-2) : last;
  const d = at?.kind === 'model' ? (at.result as unknown as Decision) : undefined;
  if (d?.type !== 'call') return;
  const answer = last?.kind === 'approval' ? ((last.result as Args).approved === true ? 'yes' : 'no') : undefined;
  return { call: d, answer } as { call: { tool: string; args: Args }; answer?: 'yes' | 'no' };
}

/** The outcome of a call is unknown. Find out without doing it twice. */
async function settle(c: Ctx, s: Step, steps: Step[]) {
  const tool = c.agent.tools.find(t => t.name === s.name);
  if (!tool) { await c.store.finish(c.run, { error: `${s.name} was removed while a call to it was open.` }); return 'failed' as const; }
  const key = keyFor(c.run, s.seq);
  if (tool.recovery === 'ask' || s.failures >= c.limits.maxFailures || s.tries - s.failures > c.limits.maxCrashes) {
    await c.store.finish(c.run, { error: `Needs a person: ${s.name} was sent and its result is unknown. Key ${key}.` });
    return 'failed' as const;
  }
  if (tool.recovery === 'lookup') {
    let found: Json | undefined;
    try { found = await tool.find!(key, { tenant: c.run.tenant, signal: withTimeout(c) }); }
    catch { return later(c, s); }
    if (found !== undefined) return record(c, s, found);
  }
  await c.store.retrying(c.run, s.seq, c.worker);
  s.tries++;
  return send(c, tool, s);
}

async function send(c: Ctx, tool: Tool, s: Step) {
  // A worker that was paused can wake up here after losing the run. Checking now leaves only
  // the gap between this line and the network, and the key covers that for services that honour it.
  if (!c.stillMine()) throw new LostLease();
  let result: Json;
  try {
    result = await tool.call(s.request, { key: keyFor(c.run, s.seq), tenant: c.run.tenant, worker: c.worker, signal: withTimeout(c) });
  } catch (e) {
    if (e instanceof Refused) return record(c, s, { error: e.message });
    return later(c, s);
  }
  return record(c, s, result);
}

async function record(c: Ctx, s: Step, result: Json) {
  await c.store.toolDone(c.run, s.seq, result);
  s.state = 'done'; s.result = result;
  return 'settled' as const;
}
async function later(c: Ctx, s: Step) {
  if (!c.stillMine()) throw new LostLease();
  await c.store.failed(c.run, s.seq, c.limits.backoffMs * 2 ** s.failures * (1 + Math.random()));
  return 'sleeping' as const;
}
const withTimeout = (c: Ctx) => AbortSignal.any([c.signal, AbortSignal.timeout(c.limits.callTimeoutMs)]);
const local = (seq: number, kind: Step['kind'], name: string, state: Step['state'], request: Args, result: Json, worker: string): Step =>
  ({ seq, kind, name, state, request, result, tries: 1, failures: 0, worker, started_at: new Date(), finished_at: null });
