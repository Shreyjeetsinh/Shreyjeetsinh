import { useState } from "react";
import { sourceName, sources, type Source, type SyncRun } from "../core/types.ts";
import { useLoad, type ViewProps } from "./app.tsx";
import { api } from "./client.ts";
import { clock, count } from "./format.ts";

const holds: Record<Source, string> = { crm: "Customers and contracts", jobs: "Planned and finished visits", invoicing: "Invoices and drafts", support: "Tickets and promised visits" };

function outcome(run: SyncRun) {
  if (!run.ok) return `No answer after ${run.attempts} tries. The last good data was kept.`;
  const parts = [`${run.added} new`, `${run.changed} changed`, `${run.same} already up to date`];
  if (run.older) parts.push(`${count(run.older, "outdated version")} ignored`);
  if (run.rejected.length) parts.push(`${run.rejected.length} set aside`);
  return parts.join(", ");
}

export function Connections({ say }: ViewProps) {
  const { data, error, again } = useLoad<{ runs: SyncRun[]; lastGood: Partial<Record<Source, string>>; down: Source[] }>("/connections");
  const [busy, setBusy] = useState<Source>();
  if (error) return <p className="empty">{error}</p>;
  if (!data) return <p className="empty">Checking the four tools…</p>;

  const act = async (source: Source, path: string, what?: string) => {
    setBusy(source);
    try {
      say(`${sourceName[source]}: ${outcome(await api<SyncRun>("POST", `/connections/${source}/${path}`, { body: what && { what } }))}`);
    } catch (e) {
      say((e as Error).message);
    }
    await again();
    setBusy(undefined);
  };
  const broken = data.down.length;

  return (
    <>
      <section className="lead">
        <h1>{broken ? `${count(broken, "tool")} not answering, and the rest carry on` : "Four tools connected. Try to break one."}</h1>
        <p>Send the same data twice, deliver an old update late, or take a tool offline. Then look at the worklist and the figures.</p>
      </section>
      <section className="tools">
        {sources.map((s) => {
          const latest = data.runs.find((r) => r.source === s);
          const down = data.down.includes(s);
          const bad = data.runs.find((r) => r.source === s && r.rejected.length)?.rejected[0];
          return (
            <article key={s} className={down ? "down" : ""} aria-busy={busy === s}>
              <h2>{sourceName[s]}</h2>
              <p>{holds[s]}</p>
              <p className="state"><b>{down ? "Offline" : "Connected"}</b> Last read {data.lastGood[s] ? clock(data.lastGood[s]) : "never"}</p>
              <p>{latest && outcome(latest)}</p>
              {bad && <p className="stale"><code>{bad.id}</code> was set aside: {bad.why}.</p>}
              <div className="acts">
                <button className="main" disabled={!!busy} onClick={() => void act(s, "sync")}>Read now</button>
                <button disabled={!!busy} onClick={() => void act(s, "demo", "again")}>Send everything twice</button>
                <button disabled={!!busy} onClick={() => void act(s, "demo", "late")}>Deliver an old update</button>
                <button disabled={!!busy} onClick={() => void act(s, "demo", down ? "online" : "offline")}>{down ? "Bring back online" : "Take offline"}</button>
              </div>
            </article>
          );
        })}
      </section>
      <section className="log">
        <h2>Every read, newest first</h2>
        <ol>{data.runs.slice(0, 12).map((r, n) => <li key={data.runs.length - n}><time>{clock(r.at)}</time><b>{sourceName[r.source]}</b><span>{outcome(r)}</span></li>)}</ol>
      </section>
    </>
  );
}
