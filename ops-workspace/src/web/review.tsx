import { Fragment, useEffect, useState } from "react";
import type { ReviewJob } from "../core/review-api.ts";
import type { PriceItem, Trick } from "../core/review.ts";
import type { Source } from "../core/types.ts";
import { useLoad, type ViewProps } from "./app.tsx";
import { api } from "./client.ts";
import { count, day, exact, stamp } from "./format.ts";
import { Stale } from "./stale.tsx";

/** Set by the worklist, so its button lands on the right job. */
let wanted = "";
export const openJob = (id: string) => { wanted = id; };

type Act = (body: Record<string, unknown>, done?: (job: ReviewJob) => string) => Promise<void>;
type Prices = (Omit<PriceItem, "price"> & { price: number | null })[];

export function Review({ me, say }: ViewProps) {
  const { data, error, again } = useLoad<{ jobs: ReviewJob[]; prices: Prices; lastGood: Partial<Record<Source, string>>; offline: Source[] }>("/review");
  const [chosen, setChosen] = useState(wanted);
  const [busy, setBusy] = useState(false);
  useEffect(() => { wanted = chosen; }, [chosen]);
  if (error) return <p className="empty">{error}</p>;
  if (!data) return <p className="empty">Reading the engineers’ notes…</p>;

  const waiting = data.jobs.filter((j) => j.status !== "invoiced");
  const ready = waiting.filter((j) => !j.blockers && !j.problem && !j.noteChanged).length;
  const job = data.jobs.find((j) => j.jobId === chosen) ?? data.jobs[0];
  const act: Act = async (body, done) => {
    setBusy(true);
    try {
      const reply = await api<ReviewJob>("POST", `/review/${job!.jobId}`, { body: { version: job!.version, ...body } });
      say(done ? done(reply) : "");
    } catch (e) {
      say((e as Error).message);
    }
    await again();
    setBusy(false);
  };

  return (
    <>
      <section className="lead">
        <h1>{waiting.length ? `${count(waiting.length, "finished job")} to invoice, ${ready} ready to approve` : "Every finished job has its invoice"}</h1>
        <p>The AI reads the engineer’s note and suggests the lines. Code checks each one against the note, the price list and the contract. You decide.</p>
        <Stale sources={data.offline} lastGood={data.lastGood} />
      </section>
      {job && (
        <section className="review">
          <nav className="jobs" aria-label="Jobs to review">
            <ul>
              {data.jobs.map((j) => (
                <li key={j.jobId}>
                  <button aria-current={j === job ? "true" : undefined} onClick={() => setChosen(j.jobId)}>
                    <b>{j.customer}</b>
                    <span>{j.status === "invoiced" ? `Draft ${j.invoice}` : `Finished ${count(j.days, "day")} ago`}</span>
                    <em className={j.status === "invoiced" ? "done" : j.blockers || j.problem || j.noteChanged || j.status === "sending" ? "needs" : ""}>
                      {j.status === "invoiced" ? "Invoiced" : j.status === "sending" ? "No reply yet" : j.noteChanged ? "Note changed" : j.blockers ? count(j.blockers, "question") : j.problem ? "No lines yet" : "Ready"}
                    </em>
                  </button>
                </li>
              ))}
            </ul>
          </nav>
          <Job key={job.jobId} job={job} prices={data.prices} money={me.money} busy={busy} act={act} />
        </section>
      )}
    </>
  );
}

/** The note with each quoted phrase marked by its line number, and sentences nobody used underlined. */
function Note({ job }: { job: ReviewJob }) {
  const marks = job.lines.filter((l) => l.quote && !l.refused).map((l) => ({ n: job.lines.indexOf(l) + 1, at: job.note.indexOf(l.quote!), end: job.note.indexOf(l.quote!) + l.quote!.length }));
  for (const text of job.unused) marks.push({ n: 0, at: job.note.indexOf(text), end: job.note.indexOf(text) + text.length });
  marks.sort((a, b) => a.at - b.at);
  let from = 0;
  return (
    <blockquote>
      {marks.map((m) => {
        if (m.at < from) return null;
        const before = job.note.slice(from, m.at);
        from = m.end;
        const text = job.note.slice(m.at, m.end);
        return <Fragment key={m.at}>{before}{m.n ? <mark>{text}<sup>{m.n}</sup></mark> : <u>{text}</u>}</Fragment>;
      })}
      {job.note.slice(from) || (!job.note && "No note")}
    </blockquote>
  );
}

function Job({ job, prices, money, busy, act }: { job: ReviewJob; prices: Prices; money: boolean; busy: boolean; act: Act }) {
  const locked = busy || job.status !== "open";
  const diff = job.total !== null && job.estimate !== null ? job.total - job.estimate : 0;
  const trick = (name: Trick) => void act({ action: "read", trick: name }, (r) => (r.blockers ? "The mistake was caught. Look for the yellow line." : "Nothing changed."));
  return (
    <article className="job" aria-busy={busy}>
      <div className="top">
        <h2>{job.customer}</h2>
        <span><code>{job.jobId}</code> {job.kind}, finished {day(job.finishedOn)}{job.engineer && ` by ${job.engineer}`}</span>
      </div>
      <h3>Engineer’s note</h3>
      <Note job={job} />
      {job.unused.length > 0 && <p className="hint">Underlined: no line uses this. Check that nothing chargeable is hiding there.</p>}
      <p className="hint"><b>Contract.</b> {job.plan}.</p>
      {job.noteChanged && <p className="stale"><b>The engineer changed this note.</b> Read it again before you approve.</p>}
      {job.problem && !job.lines.length && <p className="stale">{job.problem}</p>}

      <h3>Invoice lines</h3>
      <ol className="lines">
        {job.lines.map((l, n) => (
          <li key={l.id} className={l.state === "ready" ? "" : "ask"}>
            <span className="no">{n + 1}</span>
            <div>
              <p><b>{l.name}</b>{l.by === "person" && <small> {l.quote ? "answered" : "added"} by hand</small>}</p>
              {l.quote && <p className="said">“{l.quote}”</p>}
              {l.state !== "ready" && <p className="why">{l.why}</p>}
              <div className="acts">
                {l.state === "quantity" && <Quantity unit={l.unit} id={`q-${job.jobId}-${l.id}`} disabled={locked} save={(quantity) => void act({ action: "quantity", line: l.id, quantity })} />}
                {l.state === "cover" && money && <>
                  <button disabled={locked} onClick={() => void act({ action: "cover", line: l.id, covered: true })}>It’s covered</button>
                  <button disabled={locked} onClick={() => void act({ action: "cover", line: l.id, covered: false })}>Charge it</button>
                </>}
                {money && job.status === "open" && <button className="quiet" disabled={locked} onClick={() => void act({ action: "remove", line: l.id })} aria-label={`Leave out ${l.name}`}>Leave out</button>}
              </div>
            </div>
            <span className="sum">
              {l.state === "refused" || l.quantity === null ? "" : `${l.quantity} ${l.unit === "hour" ? "h" : ""}${l.price === null ? "" : ` × ${exact(l.price)}`}`}
              {l.amount !== null && <b>{l.state === "refused" ? "Refused" : l.state !== "ready" ? "Not yet" : l.cover === "covered" ? "Covered" : exact(l.amount)}</b>}
              {l.amount === null && l.cover === "covered" && <b>Covered</b>}
            </span>
          </li>
        ))}
      </ol>
      {money && job.status === "open" && <Add prices={prices} job={job} locked={locked} act={act} />}

      {job.total !== null && (
        <div className="total">
          <p>{job.blockers ? "So far" : "Invoice total"} <b>{exact(job.total)}</b></p>
          {job.estimate !== null && <p className="hint">Field jobs expected {exact(job.estimate)}{!job.blockers && diff !== 0 && `. This is ${exact(Math.abs(diff))} ${diff > 0 ? "more" : "less"}`}.</p>}
        </div>
      )}
      {job.status === "invoiced" ? <p className="result">Draft <code>{job.invoice}</code> is in Invoicing.</p> : money ? (
        <div className="acts">
          <button className="main" disabled={busy || job.blockers > 0 || job.noteChanged || !job.total} onClick={() => void act({ action: "approve" }, (r) => `Draft ${r.invoice} created in Invoicing.`)}>{job.status === "sending" ? "Try again" : "Approve and create draft"}</button>
          {job.status === "sending" ? <span className="hint">Invoicing didn’t answer. The lines are locked until it does.</span> : job.blockers > 0 && <span className="hint">{count(job.blockers, "line")} to settle first.</span>}
          {job.status === "open" && <button disabled={busy} onClick={() => void act({ action: "read" }, () => "The note was read again.")}>Read the note again</button>}
        </div>
      ) : <p className="hint">You can answer how many. Finance approves the invoice.</p>}

      {job.status === "open" && money && (
        <div className="break">
          <h3>Try to break it</h3>
          <div className="acts">
            <button disabled={busy} onClick={() => trick("invent")}>AI invents a part</button>
            <button disabled={busy} onClick={() => trick("quantity")}>AI doubles a quantity</button>
            <button disabled={busy} onClick={() => trick("twice")}>AI charges twice</button>
            <button disabled={busy || job.blockers > 0 || job.noteChanged || !job.total} onClick={() => void act({ action: "approve", silent: true })}>Approve, but lose the reply</button>
          </div>
        </div>
      )}
      {job.history.length > 0 && (
        <details>
          <summary>History</summary>
          <ol>{job.history.map((h, n) => <li key={n}>{h.who} {h.what} <time>{stamp(h.at)}</time></li>)}</ol>
        </details>
      )}
    </article>
  );
}

function Quantity({ id, unit, disabled, save }: { id: string; unit: string; disabled: boolean; save: (n: number) => void }) {
  const [value, setValue] = useState("");
  const number = Number(value);
  return (
    <form onSubmit={(e) => { e.preventDefault(); save(number); }}>
      <input id={id} type="number" inputMode="decimal" min="0.25" max="1000" step="0.25" required value={value} onChange={(e) => setValue(e.target.value)} aria-label={unit === "hour" ? "Hours" : "How many"} placeholder={unit === "hour" ? "Hours" : "How many"} />
      <button className="main" disabled={disabled || !(number > 0)}>Save</button>
    </form>
  );
}

function Add({ prices, job, locked, act }: { prices: Prices; job: ReviewJob; locked: boolean; act: Act }) {
  const [open, setOpen] = useState(false);
  const free = prices.filter((p) => !job.lines.some((l) => l.code === p.code && !l.refused));
  const [code, setCode] = useState("");
  const [quantity, setQuantity] = useState("1");
  if (!open) return <button className="quiet" disabled={locked} onClick={() => setOpen(true)}>Add a line by hand</button>;
  return (
    <form className="add" onSubmit={(e) => { e.preventDefault(); setOpen(false); void act({ action: "add", code: code || free[0]!.code, quantity: Number(quantity) }); }}>
      <select id="add-code" aria-label="Item" value={code || free[0]?.code} onChange={(e) => setCode(e.target.value)}>
        {free.map((p) => <option key={p.code} value={p.code}>{p.name}{p.price !== null && `, ${exact(p.price)}`}</option>)}
      </select>
      <input id="add-quantity" type="number" min="0.25" max="1000" step="0.25" required aria-label="Quantity" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
      <button className="main" disabled={locked || !free.length}>Add</button>
      <button type="button" className="quiet" onClick={() => setOpen(false)}>Cancel</button>
    </form>
  );
}
