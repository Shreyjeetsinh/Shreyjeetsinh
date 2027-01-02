import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

/**
 * Stand-ins for a shop's order, payment and mail systems that misbehave on purpose.
 * It writes down every refund and email it really made, which is what the crash tests are judged by.
 */
export function services(o: { failBefore: number; failAfter: number; maxDelayMs: number }) {
  const refunds: { id: string; order: string; cents: number }[] = [], emails: { id: string; order: string; text: string; reference?: string; by?: string; at: number }[] = [];
  const byKey = new Map<string, (typeof refunds)[number]>();
  const stats = { calls: 0, refused: 0, silent: 0, replayed: 0 };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://x');
    let text = ''; for await (const p of req) text += p;
    const reply = (code: number, data: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
    if (url.pathname === '/ledger') return reply(200, { refunds, emails, stats });
    stats.calls++;
    await new Promise(ok => setTimeout(ok, Math.random() * o.maxDelayMs));
    if (Math.random() < o.failBefore) { stats.refused++; return reply(503, {}); }
    // The work is saved, then the line goes dead: the caller can't tell whether it happened.
    const answer = (data: unknown) => { if (Math.random() < o.failAfter) { stats.silent++; req.socket.destroy(); } else reply(200, data); };
    if (url.pathname.startsWith('/orders/')) { const order = decodeURIComponent(url.pathname.slice(8)); return answer({ order, cents: priceOf(order) }); }
    if (url.pathname === '/refunds') {
      const key = req.headers['idempotency-key'] as string, { order, cents } = JSON.parse(text);
      let r = byKey.get(key);
      if (r) stats.replayed++; else { r = { id: `re_${refunds.length + 1}`, order, cents }; refunds.push(r); byKey.set(key, r); }
      return answer(r);
    }
    if (url.pathname === '/emails' && req.method === 'GET') return answer(emails.filter(e => e.reference === url.searchParams.get('reference')));
    if (url.pathname === '/emails') { const e = { id: `em_${emails.length + 1}`, ...JSON.parse(text), by: req.headers['x-sent-by'] as string, at: Date.now() }; emails.push(e); return answer(e); }
    reply(404, {});
  });
  return { server, refunds, emails, stats };
}
/** A fixed price per order number. About one in eight needs a person. */
export const priceOf = (order: string) => { const n = Number(order.replace(/\D/g, '')) || 1; return n % 8 === 0 ? 25_000 + n % 5000 : 500 + (n * 37) % 15_000; };

if (import.meta.url === pathToFileURL(process.argv[1]!).href)
  services({ failBefore: Number(process.env.FAIL_BEFORE ?? 0), failAfter: Number(process.env.FAIL_AFTER ?? 0), maxDelayMs: Number(process.env.MAX_DELAY_MS ?? 20) }).server.listen(Number(process.env.PORT ?? 9090), () => console.log('services ready'));
