import { Refused, type Args, type Decision, type Json, type Model, type Step } from './types.ts';

/**
 * Any service with an OpenAI-style chat completions endpoint. Prices are passed in, per million tokens,
 * because they change more often than this file should.
 */
export function chatModel(o: { url: string; key: string; model: string; system: string; inPerM: number; outPerM: number; fetch?: typeof fetch }): Model {
  return {
    async next({ run, steps, tools, signal }) {
      const r = await (o.fetch ?? fetch)(`${o.url}/chat/completions`, {
        method: 'POST', signal,
        headers: { authorization: `Bearer ${o.key}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          model: o.model, parallel_tool_calls: false,
          tools: tools.map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } })),
          messages: [{ role: 'system', content: o.system }, { role: 'user', content: JSON.stringify(run.input) }, ...transcript(steps)],
        }),
      });
      if (r.status === 400 || r.status === 401 || r.status === 403 || r.status === 404) throw new Refused(`The model service refused the request (${r.status}).`);
      if (!r.ok) throw new Error(`model ${r.status}`);
      const body = await r.json() as any, msg = body.choices?.[0]?.message;
      if (!msg) throw new Error('The model sent an empty answer.');
      // tokens x dollars per million tokens = millionths of a dollar
      const costMicros = Math.ceil((body.usage?.prompt_tokens ?? 0) * o.inPerM + (body.usage?.completion_tokens ?? 0) * o.outPerM);
      return { decision: toDecision(msg), costMicros };
    },
  };
}

function toDecision(msg: any): Decision {
  const call = msg.tool_calls?.[0]?.function;
  if (!call) return { type: 'final', output: msg.content ?? '' };
  let args: Args;
  try { args = JSON.parse(call.arguments || '{}'); } catch { args = { unreadable: String(call.arguments) }; }
  return { type: 'call', tool: call.name, args };
}

/** Rebuilds the conversation from the journal. Tool output goes in as tool messages, never as instructions. */
export function transcript(steps: Step[]) {
  const out: Json[] = [];
  let id = '';
  for (const s of steps) {
    if (s.kind === 'model') {
      const d = s.result as unknown as Decision;
      if (d.type !== 'call') continue;
      id = `call_${s.seq}`;
      out.push({ role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name: d.tool, arguments: JSON.stringify(d.args) } }] });
    } else if (s.kind === 'tool' && s.state === 'done') out.push({ role: 'tool', tool_call_id: id, content: JSON.stringify(s.result) });
  }
  return out;
}
