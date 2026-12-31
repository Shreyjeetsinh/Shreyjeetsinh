import qrcode from "qrcode-generator";
import { useEffect, useState } from "react";

export type Wallet = { customer: string; stamps: number; goal: number; code: string; nextIn: number };
export type CardRow = { id: string; customer: string; phone: string; stamps: number };
export type HistoryRow = { customer: string; kind: "stamp" | "redeem" | "undo"; by: string; at: number };
export type Answer = { ok: boolean; status: number; text: string };
export type Done = { card: CardRow; repeated: boolean };
export type Last = { cardId: string; stampId: string; requestId: string };
export type Client = {
  undo(body: object): Promise<Done>;
  wallet(): Promise<Wallet>; cards(): Promise<CardRow[]>; history(): Promise<HistoryRow[]>;
  stamp(body: object): Promise<{ card: CardRow; repeated: boolean }>; redeem(body: object): Promise<{ card: CardRow; repeated: boolean }>;
};

export async function answer(p: Promise<{ card: CardRow; repeated: boolean }>): Promise<Answer> {
  try {
    const r = await p;
    return { ok: true, status: 200, text: `${r.repeated ? "Already done, nothing added" : "Done"}. ${r.card.customer} has ${r.card.stamps} ${r.card.stamps === 1 ? "stamp" : "stamps"}.` };
  } catch (e) {
    const { status = 0, message = "" } = e as { status?: number; message?: string };
    return { ok: false, status, text: status ? message : "The connection dropped. Press the button again. It will not add a second stamp." };
  }
}

function Qr({ text }: { text: string }) {
  const q = qrcode(0, "L"); q.addData(text); q.make();
  const n = q.getModuleCount(); let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  return <svg className="qr" viewBox={`-3 -3 ${n + 6} ${n + 6}`} role="img" aria-label="Card code"><rect x="-3" y="-3" width={n + 6} height={n + 6} fill="#fff" /><path d={d} fill="#17130c" shapeRendering="crispEdges" /></svg>;
}

export function Phone({ wallet }: { wallet: Wallet | null }) {
  if (!wallet) return <div className="phone"><p>Loading card</p></div>;
  const { customer, stamps, goal, code } = wallet;
  return <div className="phone">
    <h2>{customer}'s card</h2>
    <div className="dots" role="img" aria-label={`${stamps} of ${goal} stamps`}>
      {Array.from({ length: goal }, (_, i) => <i key={i} className={i < stamps ? "on" : ""} />)}
    </div>
    <p className="count">{stamps >= goal ? "A free coffee is ready" : `${goal - stamps} more for a free coffee`}</p>
    <Qr text={code} />
    <p className="small">This code changes every 30 seconds.</p>
  </div>;
}

export function Said({ a }: { a: Answer | null }) {
  return <p className={`said ${a ? (a.ok ? "yes" : "no") : ""}`} role="status">{a ? <><b>{a.ok ? "Accepted" : a.status ? "Refused" : "No answer"}</b> {a.text}</> : "Nothing scanned yet."}</p>;
}

export function Records({ client, owner, version }: { client: Client; owner: boolean; version: number }) {
  const [cards, setCards] = useState<CardRow[]>([]), [rows, setRows] = useState<HistoryRow[] | null>(null);
  useEffect(() => {
    let live = true;
    client.cards().then(c => live && setCards(c), () => live && setCards([]));
    if (owner) client.history().then(h => live && setRows(h), () => live && setRows(null)); else setRows(null);
    return () => { live = false; };
  }, [client, owner, version]);
  return <div className="two">
    <div><h3>Cards in this shop</h3><table><thead><tr><th>Customer</th><th>Phone</th><th>Stamps</th></tr></thead>
      <tbody>{cards.map(c => <tr key={c.id}><td>{c.customer}</td><td>{c.phone}</td><td>{c.stamps}</td></tr>)}</tbody></table></div>
    <div><h3>History</h3>{!rows ? <p>Only the owner can see this. The server refuses it, so hiding the button isn't the protection.</p> : !rows.length ? <p>No stamps yet.</p> :
      <table><thead><tr><th>Customer</th><th>What</th><th>Staff</th><th>Time</th></tr></thead>
        <tbody>{rows.slice(0, 8).map((r, i) => <tr key={i}><td>{r.customer}</td><td>{{ stamp: "Stamp", redeem: "Free coffee", undo: "Stamp undone" }[r.kind]}</td><td>{r.by.replace("s-", "").replace(/^./, c => c.toUpperCase())}</td><td>{new Date(r.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</td></tr>)}</tbody></table>}</div>
  </div>;
}
