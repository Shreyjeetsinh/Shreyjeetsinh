// The server's own page: sign in and use the till, or open a customer's private card link.
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { answer, Phone, Records, Said, type Answer, type Client, type Last, type Wallet } from "./parts.tsx";

async function call(path: string, body?: object) {
  const r = await fetch(`/api/${path}`, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {});
  const data = await r.json();
  if (!r.ok) throw { status: r.status, message: data.message };
  return data;
}
const token = /^#card-([\w-]+)$/.exec(location.hash)?.[1];
const client: Client = { wallet: () => call("wallet", { token }), cards: () => call("cards"), history: () => call("history"), stamp: b => call("stamp", b), redeem: b => call("redeem", b), undo: b => call("undo", b) };

function CardPage() {
  const [w, setW] = useState<Wallet | null>(null), [bad, setBad] = useState("");
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>, live = true;
    const load = () => client.wallet().then(v => { if (live) { setW(v); setBad(""); t = setTimeout(load, Math.min(v.nextIn + 200, 5000)); } }, e => { if (live) { setBad(e.message ?? "No connection."); t = setTimeout(load, 5000); } });
    void load(); return () => { live = false; clearTimeout(t); };
  }, []);
  return <section className="top"><div className="wrap one">{bad ? <p>{bad}</p> : <Phone wallet={w} />}</div></section>;
}

type Me = { name: string; role: "owner" | "staff" };
function Till({ me, out }: { me: Me; out: () => void }) {
  const [code, setCode] = useState(""), [said, setSaid] = useState<Answer | null>(null), [version, setVersion] = useState(0), [busy, setBusy] = useState(false);
  // The id stays the same until an answer arrives, so pressing again after a dropped connection is a retry.
  const [pending, setPending] = useState<{ key: string; id: string } | null>(null), [last, setLast] = useState<Last | null>(null);
  const go = async (kind: "stamp" | "redeem") => {
    const key = `${kind}|${code}`, id = pending?.key === key ? pending.id : crypto.randomUUID();
    setPending({ key, id }); setBusy(true);
    const a = await answer(client[kind]({ code: code.trim(), requestId: id }));
    setSaid(a); setBusy(false); setVersion(v => v + 1);
    if (a.status) setPending(null);
    if (a.ok) { setCode(""); setLast(kind === "stamp" ? { cardId: code.trim().split(".")[0]!, stampId: id, requestId: crypto.randomUUID() } : null); }
  };
  const undo = async () => { setBusy(true); const a = await answer(client.undo(last!)); setSaid(a); setBusy(false); setVersion(v => v + 1); if (a.status) setLast(null); };
  return <><section className="top"><div className="wrap one"><div className="till">
    <div className="head"><h1>Till, {me.name}</h1><button onClick={out}>Sign out</button></div>
    <label htmlFor="code">Code from the customer's card</label>
    <input id="code" value={code} onChange={e => setCode(e.target.value)} autoComplete="off" />
    <div className="row"><button className="main" disabled={busy || !code} onClick={() => go("stamp")}>Add a stamp</button><button disabled={busy || !code} onClick={() => go("redeem")}>Give the free coffee</button>{last && <button disabled={busy} onClick={undo}>Undo that stamp</button>}</div>
    <Said a={said} /></div></div></section>
    <section className="low"><div className="wrap one"><Records client={client} owner={me.role === "owner"} version={version} /></div></section></>;
}

function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined), [bad, setBad] = useState("");
  useEffect(() => { call("me").then(setMe, () => setMe(null)); }, []);
  const signIn = useCallback(async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const f = new FormData(e.currentTarget);
    try { setMe(await call("sign-in", { email: f.get("email"), password: f.get("password") })); setBad(""); } catch (x: any) { setBad(x.message ?? "No connection."); }
  }, []);
  if (me === undefined) return null;
  if (me) return <Till me={me} out={() => void call("sign-out", {}).finally(() => setMe(null))} />;
  return <section className="top"><div className="wrap one"><form className="till" onSubmit={signIn}>
    <h1>Sign in to the till</h1>
    <label htmlFor="email">Email</label><input id="email" name="email" type="email" autoComplete="username" required />
    <label htmlFor="password">Password</label><input id="password" name="password" type="password" autoComplete="current-password" required />
    <div className="row"><button className="main">Sign in</button></div><p role="alert">{bad}</p></form></div></section>;
}
createRoot(document.getElementById("app")!).render(token ? <CardPage /> : <App />);
