import { createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { Store } from './store.ts';
import type { Args } from './types.ts';

export type Key = { tenant: string; who: string; canApprove: boolean; hash: Buffer };
const sha = (s: string) => createHash('sha256').update(s).digest();

/** "tenant:person:approver|member:secret", separated by commas. */
export const parseKeys = (text: string): Key[] => text.split(',').filter(Boolean).map(line => {
  const [tenant, who, role, ...rest] = line.trim().split(':'), secret = rest.join(':');
  if (!tenant || !who || secret.length < 16) throw new Error('API_KEYS needs tenant:person:role:secret, with a secret of 16 characters or more.');
  return { tenant, who, canApprove: role === 'approver', hash: sha(secret) };
});

class Http extends Error { code: number; constructor(code: number, message: string) { super(message); this.code = code; } }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const page = readFileSync(new URL('../web/index.html', import.meta.url));

export function api(store: Store, o: { keys: Key[]; agents: string[]; budgetMicros: number }) {
  const who = (req: IncomingMessage) => {
    const got = sha(req.headers.authorization?.replace(/^Bearer /, '') ?? '');
    const k = o.keys.find(k => timingSafeEqual(k.hash, got));
    if (!k) throw new Http(401, 'That key is not valid.');
    return k;
  };
  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://x'), path = url.pathname, at = `${req.method} ${path}`;
    if (at === 'GET /') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'" });
      return void res.end(page);
    }
    if (at === 'GET /healthz') return send(res, 200, { ok: true });
    if (at === 'GET /readyz') { await store.pool.query('select 1'); return send(res, 200, { ok: true }); }
    if (at === 'GET /metrics') {
      const h = await store.health();
      res.writeHead(200, { 'content-type': 'text/plain; version=0.0.4' });
      return void res.end(Object.entries(h).map(([k, v]) => `# TYPE holdfast_${k} gauge\nholdfast_${k} ${v}\n`).join(''));
    }
    const me = who(req);
    if (at === 'GET /me') return send(res, 200, { tenant: me.tenant, who: me.who, canApprove: me.canApprove });
    if (at === 'GET /runs') return send(res, 200, await store.list(me.tenant));
    if (at === 'POST /runs') {
      const b = await body(req);
      if (typeof b.agent !== 'string' || !o.agents.includes(b.agent)) throw new Http(400, 'Unknown agent.');
      if (!b.input || typeof b.input !== 'object' || Array.isArray(b.input)) throw new Http(400, 'input must be an object.');
      const requestKey = req.headers['idempotency-key']?.toString().slice(0, 200);
      return send(res, 202, await store.create({ tenant: me.tenant, agent: b.agent, input: b.input, budgetMicros: o.budgetMicros, ...(requestKey && { requestKey }) }));
    }
    const m = /^\/runs\/([^/]+)(\/decision)?$/.exec(path);
    if (m && UUID.test(m[1]!)) {
      if (req.method === 'GET' && !m[2]) {
        const r = await store.get(me.tenant, m[1]!);
        if (!r) throw new Http(404, 'No such run.');
        return send(res, 200, r);
      }
      if (req.method === 'POST' && m[2]) {
        if (!me.canApprove) throw new Http(403, 'This key can look but not approve.');
        const b = await body(req);
        if (typeof b.approved !== 'boolean' || !Number.isInteger(b.seq)) throw new Http(400, 'Send seq and approved.');
        if (!await store.decide({ tenant: me.tenant, id: m[1]!, seq: b.seq as number, answer: { approved: b.approved, by: me.who } })) throw new Http(409, 'Nothing is waiting here. It may have been answered already.');
        return send(res, 200, { ok: true });
      }
    }
    throw new Http(404, 'Not found.');
  };
  return createServer((req, res) => {
    handle(req, res).catch(e => e instanceof Http ? send(res, e.code, { error: e.message }) : send(res, 503, { error: 'Try again shortly.' }));
  });
}

function send(res: ServerResponse, code: number, data: unknown) {
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
}
async function body(req: IncomingMessage): Promise<Args> {
  let size = 0; const parts: Buffer[] = [];
  for await (const p of req) { size += p.length; if (size > 65_536) throw new Http(413, 'Too large.'); parts.push(p); }
  let b: unknown;
  try { b = JSON.parse(Buffer.concat(parts).toString()); } catch { throw new Http(400, 'Send JSON.'); }
  if (!b || typeof b !== 'object') throw new Http(400, 'Send a JSON object.');
  return b as Args;
}
