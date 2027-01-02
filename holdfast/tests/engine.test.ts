import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keyFor } from '../src/engine.ts';
import { LostLease, Refused, type Json } from '../src/types.ts';
import { agent, begin, freshStore, go, pause, say, script, tool, use } from './helpers.ts';

const store = await freshStore('engine');
const add = (budgetMicros = 1e6) => store.create({ tenant: 't', agent: 'a', input: {}, budgetMicros });
const final = (id: string) => store.get('t', id).then(r => r!);

test('runs a tool, journals it and finishes', async () => {
  await add(); const run = await begin(store);
  assert.equal(await go(store, agent(script([use('act', { n: 1 }), say('ok')]), [tool({ call: async a => ({ got: a.n! }) })]), run), 'done');
  const { run: r, steps } = await final(run.id);
  assert.deepEqual([r.output, r.spent_micros, steps.map(s => s.kind)], ['ok', '200', ['model', 'tool', 'model']]);
  assert.deepEqual(steps[1]!.result, { got: 1 });
});

test('after a crash the finished steps are not repeated and the model is not paid again', async () => {
  await add(); let calls = 0;
  const m = script([use('act'), use('act'), say('ok')]);
  const a = agent(m, [tool({ call: async () => { if (++calls === 2) throw new Error('power cut'); return calls; } })]);
  const run = await begin(store);
  assert.equal(await go(store, a, run), 'sleeping');
  await pause(20);
  assert.equal(await go(store, a, await begin(store, 'w2')), 'done');
  assert.equal(m.calls, 3);
  assert.equal(calls, 3);
});

test('a retry sends the same key', async () => {
  await add(); const keys: string[] = []; const run = await begin(store);
  const a = agent(script([use('act'), say(1)]), [tool({ call: async (_, c) => { keys.push(c.key); if (keys.length === 1) throw new Error('silent'); return 1; } })]);
  await go(store, a, run); await pause(20); await go(store, a, await begin(store));
  assert.deepEqual(keys, [keyFor(run, 1), keyFor(run, 1)]);
});

test('a lookup tool is not sent twice when the service already has it', async () => {
  await add(); const sent = new Map<string, Json>(); let posts = 0; const run = await begin(store);
  const a = agent(script([use('act'), say(1)]), [tool({ recovery: 'lookup', find: async k => sent.get(k), call: async (_, c) => { posts++; sent.set(c.key, 'mailed'); throw new Error('saved, then silent'); } })]);
  await go(store, a, run); await pause(20);
  assert.equal(await go(store, a, await begin(store)), 'done');
  assert.equal(posts, 1);
  assert.equal((await final(run.id)).steps[1]!.result, 'mailed');
});

test('a tool nobody can check stops for a person instead of guessing', async () => {
  await add(); let calls = 0; const run = await begin(store);
  const a = agent(script([use('act'), say(1)]), [tool({ recovery: 'ask', call: async () => { calls++; throw new Error('silent'); } })]);
  await go(store, a, run); await pause(20);
  assert.equal(await go(store, a, await begin(store)), 'failed');
  assert.equal(calls, 1);
  assert.match((await final(run.id)).run.error!, /Needs a person/);
});

test('gives up after the allowed failures, also when only the lookup is down', async () => {
  for (const t of [tool({ call: async () => { throw new Error('down'); } }), tool({ recovery: 'lookup', find: async () => { throw new Error('down'); }, call: async () => { throw new Error('down'); } })]) {
    const { id } = await add(); let end = '';
    for (let i = 0; i < 9 && end !== 'failed'; i++) { end = await go(store, agent(script([use('act'), say(1)]), [t]), await begin(store), undefined, 3); await pause(25); }
    assert.equal(end, 'failed');
    assert.equal((await final(id)).steps[1]!.failures, 3);
  }
});

test('a crash is not blamed on the service, but a call that keeps killing workers stops', async () => {
  const { id } = await add(); let calls = 0;
  const a = agent(script([use('act'), say('ok')]), []);
  let end = '';
  for (let i = 0; i < 9 && !end; i++) {
    // The worker dies during the call: nothing is written, and the lease runs out.
    let alive = true; const die = { ...a, tools: [tool({ call: async () => { calls++; alive = false; throw new Error('killed'); } })] };
    end = await go(store, die, await begin(store, 'w', 1), () => alive).catch(() => ''); await pause(10);
  }
  const { run, steps } = await final(id);
  assert.deepEqual([end, calls, steps[1]!.failures], ['failed', 5, 0]);
  assert.match(run.error!, /Needs a person/);
});

test('a paused worker that lost its run cannot call or write', async () => {
  await add(); const old = await begin(store, 'old', 1); await pause(10);
  const fresh = await begin(store, 'new');
  assert.equal(fresh.id, old.id);
  let calls = 0; const a = agent(script([use('act'), say(1)]), [tool({ call: async () => ++calls })]);
  await assert.rejects(go(store, a, old), LostLease);
  assert.equal(calls, 0);
  assert.equal((await final(old.id)).steps.length, 0);
  assert.equal(await go(store, a, fresh), 'done');
  for (const write of [() => store.renew(old, 1), () => store.toolDone(old, 1, 'x'), () => store.finish(old, { output: 'x' }), () => store.sleep(old, 1)]) await assert.rejects(write, LostLease);
});

test('a worker whose lease ran out on its own clock does not send', async () => {
  await add(); let calls = 0; const run = await begin(store, 'w1', 1);
  await assert.rejects(go(store, agent(script([use('act'), say(1)]), [tool({ call: async () => ++calls })]), run, () => false), LostLease);
  assert.equal(calls, 0);
  await pause(10); await go(store, agent(script([use('act'), say(1)]), [tool({ call: async () => ++calls })]), await begin(store));
  assert.equal(calls, 1);
});

test('bad arguments, unknown tools and refusals go back to the model', async () => {
  await add(); const run = await begin(store);
  const act = tool({ check: a => { if (!a.n) throw new Error('n is missing'); }, call: async () => { throw new Refused('card closed'); } });
  assert.equal(await go(store, agent(script([use('act'), use('nope'), use('act', { n: 1 }), say('told')]), [act]), run), 'done');
  assert.deepEqual((await final(run.id)).steps.filter(s => s.kind === 'tool').map(s => (s.result as { error: string }).error), ['n is missing', 'There is no tool called nope.', 'card closed']);
});

test('asks a person, then carries on with the answer', async () => {
  for (const yes of [true, false]) {
    await add(); let calls = 0; const run = await begin(store);
    const a = agent(script([use('act'), say('end')]), [tool({ call: async () => ++calls })], { policy: () => ({ verdict: 'ask', why: 'big' }) });
    assert.equal(await go(store, a, run), 'waiting');
    assert.equal(await begin(store), undefined, 'nobody can pick it up while it waits');
    assert.equal(await store.decide({ tenant: 'other', id: run.id, seq: 1, answer: { approved: true } }), false, 'another company cannot answer');
    assert.equal(await store.decide({ tenant: 't', id: run.id, seq: 1, answer: { approved: yes } }), true);
    assert.equal(await store.decide({ tenant: 't', id: run.id, seq: 1, answer: { approved: true } }), false, 'only the first answer counts');
    assert.equal(await go(store, a, await begin(store)), 'done');
    assert.equal(calls, yes ? 1 : 0);
  }
});

test('stops at the budget and at the step limit', async () => {
  const loop = script(Array.from({ length: 50 }, () => use('act'))), act = tool({ call: async () => 1 });
  const a1 = await add(250); assert.equal(await go(store, agent(loop, [act]), await begin(store)), 'failed');
  assert.match((await final(a1.id)).run.error!, /budget/);
  const a2 = await add(); assert.equal(await go(store, agent(loop, [act], { maxSteps: 6 }), await begin(store)), 'failed');
  assert.match((await final(a2.id)).run.error!, /6 steps/);
});

test('a model outage waits, a refused request fails', async () => {
  await add(); const down = { next: async () => { throw new Error('502'); } }, no = { next: async () => { throw new Refused('bad key'); } };
  assert.equal(await go(store, agent(down, []), await begin(store)), 'sleeping'); await pause(20);
  assert.equal(await go(store, agent(no, []), await begin(store)), 'failed');
});

test('a removed tool with an open call fails loudly', async () => {
  const { id } = await add(); const t = tool({ call: async () => { throw new Error('x'); } });
  await go(store, agent(script([use('act')]), [t]), await begin(store)); await pause(20);
  assert.equal(await go(store, agent(script([use('act')]), []), await begin(store)), 'failed');
  assert.match((await final(id)).run.error!, /removed/);
});
