import { useState } from "react";
import { rules, sourceName, type Item, type Rule, type Source } from "../core/types.ts";
import { useLoad, type ViewProps } from "./app.tsx";
import { api } from "./client.ts";
import { count, day, money, stamp } from "./format.ts";
import { Stale } from "./stale.tsx";

type Side = { source: Source; id?: string; text: string };
const about: Record<Rule, { title: string; left: (i: Item) => Side; right: (i: Item) => Side; gap: (i: Item) => string }> = {
  unbilled: {
    title: "Finished, but never invoiced",
    left: (i) => ({ source: "jobs", id: i.left.id, text: `${i.detail[0]!.toUpperCase()}${i.detail.slice(1)} finished ${day(i.left.date)}` }),
    right: () => ({ source: "invoicing", text: "No invoice for this job" }),
    gap: (i) => count(i.days, "day"),
  },
  chasing: {
    title: "Payment is late, and they're waiting on us",
    left: (i) => ({ source: "invoicing", id: i.left.id, text: `Payment was due ${day(i.left.date)}` }),
    right: (i) => ({ source: "support", id: i.right!.id, text: `${i.detail}. Urgent, open since ${day(i.right!.date)}` }),
    gap: (i) => `${count(i.days, "day")} late`,
  },
  renewal: {
    title: "Renewal coming up after repeated breakdowns",
    left: (i) => ({ source: "crm", id: i.left.id, text: `Contract renews ${day(i.left.date)}` }),
    right: (i) => ({ source: "jobs", id: i.right!.id, text: `${i.detail} breakdowns in 60 days, the last on ${day(i.right!.date)}` }),
    gap: (i) => `${count(i.days, "day")} left`,
  },
  promised: {
    title: "Visit promised, but no job booked",
    left: (i) => ({ source: "support", id: i.left.id, text: `${i.detail}. Visit promised for ${day(i.left.date)}` }),
    right: () => ({ source: "jobs", text: "No job booked for this ticket" }),
    gap: (i) => (i.days > 0 ? `${count(i.days, "day")} late` : i.days === 0 ? "Due today" : `${count(-i.days, "day")} left`),
  },
};
const filters = { all: "Everything open", mine: "Mine", nobody: "No owner", done: "Handled" };

export function Worklist({ me, users, say }: ViewProps) {
  const { data, error, again } = useLoad<{ items: Item[]; lastGood: Partial<Record<Source, string>>; offline: Source[] }>("/worklist");
  const [filter, setFilter] = useState<keyof typeof filters>("all");
  const [busy, setBusy] = useState("");
  if (error) return <p className="empty">{error}</p>;
  if (!data) return <p className="empty">Reading four tools…</p>;

  const act = async (item: Item, path: string, body?: unknown, done?: (reply: any) => string) => {
    setBusy(item.key);
    try {
      const reply = await api("POST", `/worklist/${encodeURIComponent(item.key)}${path}`, { body });
      if (done) say(done(reply));
    } catch (e) {
      say((e as Error).message);
    }
    await again();
    setBusy("");
  };

  const open = data.items.filter((i) => !i.done);
  const unbilled = open.filter((i) => i.rule === "unbilled");
  const shown = data.items.filter((i) => (filter === "done" ? i.done : !i.done && (filter === "all" || (filter === "mine" ? i.owner === me.id : !i.owner))));
  const total = unbilled.reduce((sum, i) => sum + i.amount!, 0);

  return (
    <>
      <section className="lead">
        <h1>{me.money && unbilled.length ? `${money(total)} of finished work was never invoiced` : `${count(open.length, "thing")} fell between your tools`}</h1>
        <p>No single tool shows any of this. Mezzanine reads the CRM, field jobs, invoicing and support desk together, and lists what fell between them.</p>
        <div className="filters" role="group" aria-label="Filter the worklist">
          {Object.entries(filters).map(([id, name]) => (
            <button key={id} aria-pressed={filter === id} onClick={() => setFilter(id as keyof typeof filters)}>
              {name} <b>{(id === "done" ? data.items.filter((i) => i.done) : id === "all" ? open : open.filter((i) => (id === "mine" ? i.owner === me.id : !i.owner))).length}</b>
            </button>
          ))}
        </div>
        <Stale sources={data.offline} lastGood={data.lastGood} />
      </section>

      {!shown.length && <p className="empty">{filter === "mine" ? "Nothing has your name on it. Pick an owner on any item to hand it over." : filter === "done" ? "Nothing has been marked handled yet." : "Nothing here. Every job, invoice, ticket and contract lines up."}</p>}
      {rules.map((rule) => {
        const items = shown.filter((i) => i.rule === rule).sort((a, b) => (rule === "renewal" ? a.days - b.days : b.days - a.days));
        const longest = Math.max(...items.map((i) => Math.abs(i.days)), 1);
        const text = about[rule];
        return items.length ? (
          <section key={rule} className="group">
            <h2>{text.title}</h2>
            <ul>
              {items.map((item) => (
                <li key={item.key} aria-busy={busy === item.key}>
                  <div className="top">
                    <h3>{item.customer}</h3>
                    {item.amount !== null && <span className="amount">{money(item.amount)}</span>}
                  </div>
                  <div className="link">
                    <Plate {...text.left(item)} />
                    <div className="span">
                      <i style={{ "--w": `${Math.max(12, (Math.abs(item.days) / longest) * 100)}%` } as React.CSSProperties} />
                      <span>{text.gap(item)}</span>
                    </div>
                    <Plate {...text.right(item)} />
                  </div>
                  <div className="acts">
                    <label>
                      <span>Owner</span>
                      <select id={`owner-${item.key}`} value={item.owner ?? ""} disabled={!!busy} onChange={(e) => void act(item, "", { action: "assign", owner: e.target.value || null })}>
                        <option value="">Nobody</option>
                        {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                      </select>
                    </label>
                    {rule === "unbilled" && me.money && !item.done && (
                      <button className="main" disabled={!!busy} onClick={() => void act(item, "/invoice", undefined, (r) => `Draft ${r.invoice} created in Invoicing. This job is off the list.`)}>Create draft invoice</button>
                    )}
                    <Handle item={item} busy={!!busy} act={act} />
                    {item.history.length > 0 && (
                      <details>
                        <summary>History</summary>
                        <ol>{item.history.map((h, n) => <li key={n}>{h.who} {h.what} <time>{stamp(h.at)}</time></li>)}</ol>
                      </details>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null;
      })}
    </>
  );
}

function Plate({ source, id, text }: Side) {
  return (
    <div className={id ? "plate" : "plate none"}>
      <span>{sourceName[source]}{id && <code>{id}</code>}</span>
      <p>{text}</p>
    </div>
  );
}

function Handle({ item, busy, act }: { item: Item; busy: boolean; act: (item: Item, path: string, body: unknown, done?: () => string) => Promise<void> }) {
  const [note, setNote] = useState<string>();
  if (item.done) return <button disabled={busy} onClick={() => void act(item, "", { action: "reopen" })}>Put back on the list</button>;
  if (note === undefined) return <button disabled={busy} onClick={() => setNote("")}>Mark handled</button>;
  return (
    <form onSubmit={(e) => { e.preventDefault(); void act(item, "", { action: "done", note }, () => `${item.customer} marked handled.`); }}>
      <input id={`note-${item.key}`} autoFocus maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} aria-label="What was done (optional)" placeholder="What was done (optional)" />
      <button className="main" disabled={busy}>Mark handled</button>
      <button type="button" className="quiet" onClick={() => setNote(undefined)}>Cancel</button>
    </form>
  );
}
