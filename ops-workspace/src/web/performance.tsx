import { useEffect, useRef, useState } from "react";
import { addDays } from "../core/dates.ts";
import { sourceName, type Performance as Figures, type Source, type Trace, type TraceSet } from "../core/types.ts";
import { useLoad, type ViewProps } from "./app.tsx";
import { count, day, money, stamp } from "./format.ts";
import { Stale } from "./stale.tsx";

/** Cents to thousands, such as 12k, short enough to sit above a bar on a phone. */
const short = (cents: number) => `${(cents / 100_000).toFixed(cents < 1_000_000 ? 1 : 0)}k`;

type Shown = { title: string; set: TraceSet };

export function Performance(_: ViewProps) {
  const { data, error } = useLoad<Figures & { money: boolean; lastGood: Partial<Record<Source, string>>; offline: Source[] }>("/performance");
  const [shown, setShown] = useState<Shown>();
  if (error) return <p className="empty">{error}</p>;
  if (!data) return <p className="empty">Adding it up…</p>;

  const { now, before } = data.daysToInvoice;
  const value = (w: Figures["weeks"][number]) => (data.money ? [w.invoiced, w.waiting] : [w.invoicedJobs, w.waitingJobs]) as [number, number];
  const top = Math.max(...data.weeks.map((w) => value(w)[0] + value(w)[1]), 1);
  const show = (n: number) => (data.money ? money(n) : count(n, "job"));
  // 28px is the line that holds each bar's total.
  const bar = (n: number) => ({ height: `calc((100% - 28px) * ${n / top})` });
  const faster = now !== null && before !== null ? before - now : 0;

  return (
    <>
      <section className="lead">
        <h1>{faster > 0 ? `Invoices now go out ${count(faster, "day")} sooner than last month` : faster < 0 ? `Invoices now take ${count(-faster, "day")} longer than last month` : "Invoices go out as fast as last month"}</h1>
        <p>Select any figure to see the records behind it, with their original IDs and when each one was last read.</p>
        <Stale sources={data.offline} lastGood={data.lastGood} />
      </section>
      <section className="figures">
        <button onClick={() => setShown({ title: "Finished 3 or more days ago, with no invoice", set: { of: "waiting" } })}>
          <b>{data.money ? money(data.waiting.amount) : count(data.waiting.count, "job")}</b>
          <span>{data.money ? `waiting to be invoiced, across ${count(data.waiting.count, "job")}` : "waiting to be invoiced"}</span>
        </button>
        <button onClick={() => setShown({ title: "Jobs invoiced in the last 30 days", set: { of: "daysToInvoice" } })}>
          <b>{now === null ? "None yet" : count(now, "day")}</b>
          <span>from finished to invoiced, median of the last 30 days{before !== null && `. It was ${before} the month before`}</span>
        </button>
        <button onClick={() => setShown({ title: "Customers with 2 or more breakdowns in 30 days", set: { of: "repeats" } })}>
          <b>{count(data.repeats.length, "customer")}</b>
          <span>had repeated breakdowns this month{data.repeats[0] && `, most of all ${data.repeats[0].customer} with ${data.repeats[0].breakdowns}`}</span>
        </button>
      </section>
      <section className="chart">
        <h2>Work finished each week</h2>
        <p className="key"><i /> Invoiced <i className="wait" /> Not invoiced yet</p>
        <div className="bars">
          {data.weeks.map((w, n) => {
            const [billed, waiting] = value(w);
            return (
              <button key={w.start} onClick={() => setShown({ title: `Finished ${day(w.start)} to ${day(addDays(w.start, 6))}`, set: { of: "week", start: w.start } })}
                aria-label={`Week of ${day(w.start)}: ${show(billed)} invoiced, ${show(waiting)} not invoiced yet`}>
                <span className="total">{data.money ? short(billed + waiting) : billed + waiting}</span>
                <i className="wait" style={bar(waiting)} />
                <i style={bar(billed)} />
                <time className={n % 2 ? "odd" : ""}>{day(w.start)}</time>
              </button>
            );
          })}
        </div>
      </section>
      {shown && <Records {...shown} close={() => setShown(undefined)} />}
    </>
  );
}

function Records({ title, set, close }: Shown & { close: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const { data, error } = useLoad<{ rows: Trace[] }>("/records", set);
  useEffect(() => { box.current?.showModal(); }, []);
  const rows = data?.rows ?? [];
  const withMoney = rows.some((r) => r.value !== null);
  return (
    <dialog ref={box} onClose={close} onClick={(e) => e.target === box.current && close()} aria-labelledby="records-title">
      <div>
        <div className="top">
          <h2 id="records-title">{title}</h2>
          <button onClick={close}>Close</button>
        </div>
        {error || !data ? <p>{error || "Finding the records…"}</p> : !rows.length ? <p>No records.</p> : (
          <>
            <p>{count(rows.length, "job")}{withMoney && `, ${money(rows.reduce((sum, r) => sum + r.value!, 0))} in total`}. {sourceName.jobs} last read {stamp(rows[0]!.syncedAt)}.</p>
            <ul className="records">
              {rows.map((r) => (
                <li key={r.id}>
                  <div className="top"><h3>{r.customer}</h3>{r.value !== null && <span className="amount">{money(r.value)}</span>}</div>
                  <p><code>{r.id}</code> {r.kind}, finished {day(r.finishedOn)}. Changed in {sourceName.jobs} {stamp(r.updatedAt)}.</p>
                  <p>{r.invoice ? <><code>{r.invoice.id}</code> issued {day(r.invoice.issuedOn)}. Changed in {sourceName.invoicing} {stamp(r.invoice.updatedAt)}.</> : <mark>No invoice</mark>}</p>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </dialog>
  );
}
