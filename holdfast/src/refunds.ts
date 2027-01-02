import { Refused, type Agent, type Args, type Decision, type Json, type Model, type Policy, type Tool } from './types.ts';

/** The example agent: handles a refund request end to end. Amounts are in cents. */
export const ASK_ABOVE = 20_000;

async function http(base: string, path: string, init: RequestInit & { signal: AbortSignal }): Promise<Json> {
  const r = await fetch(base + path, { ...init, headers: { 'content-type': 'application/json', ...init.headers } });
  if (r.status >= 400 && r.status < 500 && r.status !== 429) throw new Refused((await r.text()).slice(0, 200));
  if (!r.ok) throw new Error(`${path} answered ${r.status}`);
  return await r.json() as Json;
}
const str = (a: Args, k: string) => { if (typeof a[k] !== 'string' || !a[k]) throw new Error(`${k} must be text.`); return a[k] as string; };
const cents = (a: Args, k: string) => { const v = a[k]; if (!Number.isSafeInteger(v) || (v as number) <= 0) throw new Error(`${k} must be a whole number of cents above 0.`); return v as number; };
const schema = (p: { [k: string]: 'string' | 'integer' }): Args =>
  ({ type: 'object', additionalProperties: false, required: Object.keys(p), properties: Object.fromEntries(Object.entries(p).map(([k, type]) => [k, { type }])) });

export function refundTools(base: string): Tool[] {
  return [
    {
      name: 'get_order', description: 'Look up an order by its number.', recovery: 'retry', parameters: schema({ order: 'string' }),
      check: a => { str(a, 'order'); },
      call: (a, c) => http(base, `/orders/${encodeURIComponent(str(a, 'order'))}`, { signal: c.signal }),
    },
    { // The payment service honours an idempotency key, so sending again is safe.
      name: 'refund', description: 'Send money back for an order.', recovery: 'retry', parameters: schema({ order: 'string', cents: 'integer' }),
      check: a => { str(a, 'order'); cents(a, 'cents'); },
      call: (a, c) => http(base, '/refunds', { method: 'POST', body: JSON.stringify(a), signal: c.signal, headers: { 'idempotency-key': c.key } }),
    },
    { // The mail service doesn't, but it can be searched by our reference.
      name: 'send_email', description: 'Email the customer on an order.', recovery: 'lookup', parameters: schema({ order: 'string', text: 'string' }),
      check: a => { str(a, 'order'); str(a, 'text'); },
      call: (a, c) => http(base, '/emails', { method: 'POST', body: JSON.stringify({ ...a, reference: c.key }), signal: c.signal, headers: { 'x-sent-by': c.worker ?? '' } }),
      find: async (key, c) => (await http(base, `/emails?reference=${encodeURIComponent(key)}`, { signal: c.signal }) as Json[])[0],
    },
  ];
}

/** Rules the model can't argue with. They read the journal, so they judge facts and not the model's word. */
export const refundPolicy: Policy = ({ tool, args }, run, steps) => {
  if (args.order !== run.input.order) return { verdict: 'deny', why: 'This run may only touch the order it was started for.' };
  if (tool !== 'refund') return { verdict: 'allow' };
  const order = steps.findLast(s => s.kind === 'tool' && s.name === 'get_order' && s.state === 'done')?.result as Args | undefined;
  if (!order || typeof order.cents !== 'number') return { verdict: 'deny', why: 'Look up the order first.' };
  const paid = steps.filter(s => s.kind === 'tool' && s.name === 'refund' && !(s.result as Args | null)?.error).reduce((n, s) => n + Number(s.request.cents), 0);
  if (paid + Number(args.cents) > order.cents) return { verdict: 'deny', why: 'That is more than the customer paid.' };
  if (Number(args.cents) > ASK_ABOVE) return { verdict: 'ask', why: `Refund of ${(Number(args.cents) / 100).toFixed(2)} on order ${args.order}.` };
  return { verdict: 'allow' };
};

/** Stands in for a language model so that tests and crash runs give the same answers every time. */
export const scriptedModel = (costMicros = 1200, thinkMs = 0): Model => ({
  async next({ run, steps, signal }) {
    if (thinkMs) await new Promise<void>((ok, no) => { const t = setTimeout(ok, thinkMs); signal.addEventListener('abort', () => { clearTimeout(t); no(signal.reason); }, { once: true }); });
    const order = run.input.order!, done = (n: string) => steps.findLast(s => s.kind === 'tool' && s.name === n)?.result as Args | undefined;
    const call = (tool: string, args: Args): Decision => ({ type: 'call', tool, args });
    const found = done('get_order'), refund = done('refund'), mail = done('send_email');
    const decision: Decision = !found ? call('get_order', { order })
      : !refund ? call('refund', { order, cents: found.cents! })
      : !mail ? call('send_email', { order, text: refund.error ? 'We could not refund this order.' : 'Your refund is on its way.' })
      : { type: 'final', output: { refunded: refund.error ? 0 : found.cents! } };
    return { decision, costMicros };
  },
});

export const refundAgent = (base: string, model: Model = scriptedModel()): Agent =>
  ({ name: 'refunds', model, tools: refundTools(base), policy: refundPolicy, maxSteps: 20 });
