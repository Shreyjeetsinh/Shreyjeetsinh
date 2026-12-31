// The public demo. The real rules (src/core) run in the browser on sample data, with a clock you can move.
import { useCallback, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { makeCode, sha256, STEP_MS } from "../core/codes.ts";
import { memoryStore } from "../core/memory.ts";
import { service } from "../core/service.ts";
import type { Actor, Card } from "../core/types.ts";
import { answer, Phone, Records, Said, type Answer, type Client, type Last, type Wallet } from "./parts.tsx";

const people: Actor[] = [
  { staffId: "s-omar", shopId: "corner", name: "Omar", role: "staff" },
  { staffId: "s-lina", shopId: "corner", name: "Lina", role: "owner" },
  { staffId: "s-sara", shopId: "harbour", name: "Sara", role: "staff" },
];
const label = ["Omar, staff at Corner Coffee", "Lina, owner of Corner Coffee", "Sara, staff at another shop"];
const id = () => crypto.randomUUID();
let skew = 0; const now = () => Date.now() + skew;
const SECRET = `${id()}${id()}`, TOKEN = `${id()}${id()}`;
const blank = { phone: "", lastCodeStep: 0, events: [] as Card["events"] };
const store = memoryStore([
  { ...blank, id: "c-maya", shopId: "corner", customer: "Maya", phone: "555 0142", stamps: 6, walletHash: await sha256(TOKEN) },
  { ...blank, id: "c-tariq", shopId: "corner", customer: "Tariq", phone: "555 0177", stamps: 4, walletHash: "none-1" },
  { ...blank, id: "c-noor", shopId: "harbour", customer: "Noor", phone: "555 0103", stamps: 10, walletHash: "none-2" },
]);
const s = service(store, SECRET, now);
const stampsNow = async () => (await store.get("corner", "c-maya"))!.stamps;
const fresh = () => { skew += STEP_MS; return makeCode(SECRET, "c-maya", now()); };
const omar = people[0]!, sara = people[2]!;

const tricks: { name: string; how: string; run: () => Promise<Answer> }[] = [
  { name: "Scan the same code twice", how: "Two different tills, one code", run: async () => { const code = await fresh(); await s.stamp(omar, { code, requestId: id() }); return answer(s.stamp(omar, { code, requestId: id() })); } },
  { name: "Tap 20 times on a slow network", how: "One request, sent 20 times at once", run: async () => { const body = { code: await fresh(), requestId: id() }; return (await Promise.all(Array.from({ length: 20 }, () => answer(s.stamp(omar, body))))).at(-1)!; } },
  { name: "Use an old screenshot", how: "A code from a minute and a half ago", run: async () => { const code = await fresh(); skew += 3 * STEP_MS; return answer(s.stamp(omar, { code, requestId: id() })); } },
  { name: "Change the code to Tariq's card", how: "The customer name is edited, the signature isn't", run: async () => answer(s.stamp(omar, { code: (await fresh()).replace("c-maya", "c-tariq"), requestId: id() })) },
  { name: "Scan it at another shop", how: "Sara works for a different customer of the platform", run: async () => answer(s.stamp(sara, { code: await fresh(), requestId: id() })) },
  { name: "Open the history as staff", how: "Omar calls the owner's page directly", run: async () => { try { await s.history(omar); return { ok: true, status: 200, text: "Opened." }; } catch (e: any) { return { ok: false, status: e.status, text: e.message }; } } },
];

function Demo() {
  const [who, setWho] = useState(0), [wallet, setWallet] = useState<Wallet | null>(null), [said, setSaid] = useState<Answer | null>(null);
  const [version, setVersion] = useState(0), [busy, setBusy] = useState(false), [last, setLast] = useState<Last | null>(null);
  const [results, setResults] = useState<Record<number, { a: Answer; from: number; to: number }>>({});
  const me = people[who]!;
  const client = useMemo<Client>(() => ({ wallet: () => s.wallet(TOKEN), cards: () => s.cards(me), history: () => s.history(me), stamp: b => s.stamp(me, b), redeem: b => s.redeem(me, b), undo: b => s.undo(me, b) }), [me]);
  const refresh = useCallback(async () => { setWallet(await s.wallet(TOKEN)); setVersion(v => v + 1); }, []);
  useEffect(() => { void refresh(); const t = setInterval(async () => setWallet(await s.wallet(TOKEN)), 1000); return () => clearInterval(t); }, [refresh]);
  const act = async (fn: () => Promise<void>) => { setBusy(true); try { await fn(); await refresh(); } finally { setBusy(false); } };
  const scan = (kind: "stamp" | "redeem") => act(async () => {
    const requestId = id(), a = await answer(client[kind]({ code: wallet!.code, requestId }));
    setSaid(a); if (a.ok) setLast(kind === "stamp" ? { cardId: "c-maya", stampId: requestId, requestId: id() } : null);
  });
  const undo = () => act(async () => { const a = await answer(client.undo(last!)); setSaid(a); setLast(null); });
  const trick = (i: number) => act(async () => { const from = await stampsNow(); const a = await tricks[i]!.run(); const to = await stampsNow(); setResults(r => ({ ...r, [i]: { a, from, to } })); });

  return <>
    <section className="top"><div className="wrap">
      <Phone wallet={wallet} />
      <div className="till">
        <h1>A loyalty card you can try to cheat</h1>
        <p>Maya's phone shows a code and staff scan it at the till. Sample shop, sample people.</p>
        <label htmlFor="who">Who is at the till</label>
        <select id="who" value={who} onChange={e => { setWho(Number(e.target.value)); setSaid(null); }}>{label.map((l, i) => <option key={l} value={i}>{l}</option>)}</select>
        <div className="row">
          <button className="main" disabled={busy} onClick={() => scan("stamp")}>Scan and add a stamp</button>
          <button disabled={busy} onClick={() => scan("redeem")}>Give the free coffee</button>
          {last && <button disabled={busy} onClick={undo}>Undo that stamp</button>}
          <button disabled={busy} onClick={() => act(async () => { skew += STEP_MS; })}>Skip 30 seconds</button>
        </div>
        <Said a={said} />
      </div>
    </div></section>
    <section className="mid"><div className="wrap one">
      <div className="head"><h2>Six ways to cheat</h2><button disabled={busy} onClick={async () => { for (let i = 0; i < tricks.length; i++) await trick(i); }}>Try all six</button></div>
      <ul className="tricks">{tricks.map((t, i) => { const r = results[i]; return <li key={t.name}>
        <div><b>{t.name}</b><span>{t.how}</span></div>
        <p role="status">{r ? <><b>{r.a.ok ? "Accepted" : "Refused"}</b> {r.a.text}{i !== 5 && <span>{r.from} → {r.to} stamps</span>}</> : ""}</p>
        <button aria-label={`Try: ${t.name}`} disabled={busy} onClick={() => trick(i)}>Try it</button></li>; })}</ul>
      <p className="small">The first two add exactly one stamp, because the first scan is honest.</p>
    </div></section>
    <section className="low"><div className="wrap one">
      <h2>What {me.name} can see</h2>
      <Records client={client} owner={me.role === "owner"} version={version} />
    </div></section>
    <section className="end"><div className="wrap two">
      <div><h2>What is behind it</h2>
        <p>This page runs the same rule code as the server, on data in your browser. The server version uses Node.js and MongoDB, with sign-in, limited password tries and sessions that end after eight hours.</p>
        <p><a href="https://github.com/Shreyjeetsinh/Shreyjeetsinh/tree/COMMIT/loyalty-card">Read the code and tests on GitHub</a></p></div>
      <div><h2>Before every release</h2>
        <ul className="plain"><li>GitHub checks the types and scans packages for known problems.</li><li>The rules run against a real MongoDB, including 20 scans at once.</li><li>The server is built as a container, started, and asked to sign someone in.</li></ul>
        <p className="small">Not included: Apple Wallet and Google Wallet passes, WhatsApp messages and camera scanning. Built with Claude Code.</p></div>
    </div></section>
  </>;
}
createRoot(document.getElementById("app")!).render(<Demo />);
