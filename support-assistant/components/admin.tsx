"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { guideLink } from "@/lib/api";
import { costUsd, estimate, models, type ModelId } from "@/lib/pricing";
import { clearLog, sampleLog, setLimit, spentThisMonth, startOfDay, useStore, type LogEntry } from "@/lib/store";

const usd = (n: number) => (n > 0 && n < 0.01 ? "under $0.01" : n.toLocaleString("en-US", { style: "currency", currency: "USD" }));

const count = (entries: LogEntry[]) => {
  const found = new Map<string, { question: string; topic: string; source?: string; n: number }>();
  for (const e of entries) {
    const key = e.question.toLowerCase().replace(/[?.!\s]+$/, "");
    const row = found.get(key) ?? { question: e.question, topic: e.topic, source: e.source, n: 0 };
    row.n++;
    found.set(key, row);
  }
  return [...found.values()].sort((a, b) => b.n - a.n);
};

const link = "font-medium text-door underline underline-offset-2";
const field = "mt-1 block w-full rounded border border-slate/60 bg-white px-3 py-2";

function DailyChart({ entries, now }: { entries: LogEntry[]; now: number }) {
  const [active, setActive] = useState<number>();
  const days = Array.from({ length: 15 }, (_, i) => {
    const d = new Date(startOfDay(now));
    d.setDate(d.getDate() - 14 + i);
    const on = entries.filter((e) => startOfDay(e.at) === d.getTime());
    const missed = on.filter((e) => e.kind === "unknown").length;
    return { label: d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }), handled: on.length - missed, missed };
  });
  const max = Math.max(4, ...days.map((d) => d.handled + d.missed));
  const shown = active === undefined ? undefined : days[active];
  return (
    <figure className="mt-3 border-y border-line bg-white px-4 py-4">
      <figcaption className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
        <span className="flex items-center gap-2"><span className="size-3 rounded-sm bg-[#8a2c47]" />Handled by the assistant</span>
        <span className="flex items-center gap-2"><span className="size-3 rounded-sm bg-brass" />Not in the guides</span>
        <span className="w-full min-h-5 text-slate sm:ml-auto sm:w-auto" role="status">{shown && `${shown.label}: ${shown.handled} handled, ${shown.missed} not in the guides`}</span>
      </figcaption>
      <div className="mt-4 flex h-40 items-stretch border-b border-slate/50" onMouseLeave={() => setActive(undefined)}>
        {days.map((d, i) => (
          <button
            key={d.label}
            type="button"
            aria-label={`${d.label}: ${d.handled} handled, ${d.missed} not in the guides`}
            onMouseEnter={() => setActive(i)}
            onFocus={() => setActive(i)}
            onClick={() => setActive(i)}
            className={`flex flex-1 flex-col items-center justify-end gap-[2px] ${active === i ? "bg-sky/60" : ""}`}
          >
            {d.missed > 0 && <span className="w-3/5 max-w-6 rounded-t bg-brass" style={{ height: `${(d.missed / max) * 100}%` }} />}
            {d.handled > 0 && <span className={`w-3/5 max-w-6 bg-[#8a2c47] ${d.missed ? "" : "rounded-t"}`} style={{ height: `${(d.handled / max) * 100}%` }} />}
          </button>
        ))}
      </div>
      <div className="mt-1.5 flex text-xs text-slate">
        {days.map((d, i) => <span key={d.label} className="flex-1 text-center whitespace-nowrap">{i % 7 === 0 ? d.label : ""}</span>)}
      </div>
    </figure>
  );
}

function CostEstimate() {
  const [people, setPeople] = useState(3000);
  const [each, setEach] = useState(4);
  const [model, setModel] = useState<ModelId>("anthropic/claude-haiku-5.5");
  const questions = people * each;
  return (
    <div>
      <h3 className="font-semibold">Estimate a full launch</h3>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="text-sm">Users<input type="number" min={0} value={people} onChange={(e) => setPeople(Math.max(0, e.target.valueAsNumber || 0))} className={field} /></label>
        <label className="text-sm">Questions each, per month<input type="number" min={0} value={each} onChange={(e) => setEach(Math.max(0, e.target.valueAsNumber || 0))} className={field} /></label>
        <label className="text-sm sm:col-span-2">Model
          <select value={model} onChange={(e) => setModel(e.target.value as ModelId)} className={field}>
            {Object.entries(models).map(([id, m]) => <option key={id} value={id}>{m.label}</option>)}
          </select>
        </label>
      </div>
      <p className="mt-4 text-lg font-semibold">About {usd(costUsd(model, questions * estimate.input, questions * estimate.output))} a month</p>
      <p className="mt-1 text-sm text-slate">
        {questions.toLocaleString("en-US")} questions, assuming {estimate.input.toLocaleString("en-US")} tokens read and {estimate.output} written for each. {models[model].label} costs ${models[model].input.toFixed(2)} per million tokens read and ${models[model].output.toFixed(2)} per million written.
      </p>
    </div>
  );
}

const noop = () => () => {};

/** `limitNote` replaces the explanation under the monthly limit. */
export function Admin({ limitNote }: { limitNote?: string }) {
  const { log, tickets, limitUsd } = useStore();
  const ready = useSyncExternalStore(noop, () => true, () => false);
  const [withSample, setWithSample] = useState(true);
  const [now] = useState(() => Date.now());
  const entries = useMemo(() => (withSample ? [...sampleLog(now), ...log] : log).filter((e) => e.at >= startOfDay(now) - 14 * 86_400_000), [withSample, log, now]);

  if (!ready) return <main className="mx-auto w-full max-w-5xl px-4 py-8 md:px-8"><h1 className="text-3xl font-bold tracking-tight">Support admin</h1></main>;

  const missed = entries.filter((e) => e.kind === "unknown");
  const handled = entries.length - missed.length;
  const cost = entries.reduce((a, e) => a + e.costUsd, 0);
  const spent = spentThisMonth(log);

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-8 md:px-8">
      <h1 className="text-3xl font-bold tracking-tight">Support admin</h1>
      <p className="mt-2 max-w-prose text-slate">What people ask, what the assistant couldn’t answer, and what it costs. Your own questions are kept only in this browser.</p>
      <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2">
        <label className="flex items-center gap-2"><input type="checkbox" checked={withSample} onChange={(e) => setWithSample(e.target.checked)} className="size-4 accent-door" />Include two weeks of made-up questions</label>
        {(log.length > 0 || tickets.length > 0) && <button type="button" onClick={clearLog} className={link}>Clear my questions and tickets</button>}
      </div>

      {entries.length === 0 ? (
        <p className="mt-8 border-y border-line bg-white px-4 py-6">No questions yet. <Link href="/" className={link}>Ask the assistant something</Link> and it will show up here.</p>
      ) : (
        <>
          <section className="mt-8">
            <h2 className="text-lg font-bold">Last 14 days and today</h2>
            <p className="mt-1">
              {entries.length} questions. The assistant handled {handled} ({Math.round((handled / entries.length) * 100)}%) and passed on {missed.length}. AI cost {usd(cost)}{withSample ? ", which includes an estimate for the made-up questions" : ""}.
            </p>
            <DailyChart entries={entries} now={now} />
          </section>

          <div className="mt-9 grid gap-9 md:grid-cols-2">
            <section>
              <h2 className="text-lg font-bold">Not in the guides</h2>
              <p className="mt-1 text-sm text-slate">Each of these is a guide worth writing.</p>
              <ul className="mt-2 divide-y divide-line border-y border-line bg-white">
                {count(missed).slice(0, 7).map((r) => (
                  <li key={r.question} className="flex justify-between gap-4 px-4 py-2.5"><span className="min-w-0 break-words">{r.question}</span><span className="font-semibold">{r.n}</span></li>
                ))}
                {!missed.length && <li className="px-4 py-2.5 text-slate">Nothing so far.</li>}
              </ul>
            </section>
            <section>
              <h2 className="text-lg font-bold">Asked most</h2>
              <p className="mt-1 text-sm text-slate">Questions the assistant took off your team.</p>
              <ul className="mt-2 divide-y divide-line border-y border-line bg-white">
                {count(entries.filter((e) => e.kind !== "unknown")).slice(0, 7).map((r) => (
                  <li key={r.question} className="flex justify-between gap-4 px-4 py-2.5">
                    {r.source ? <a {...guideLink(r.source)} className="min-w-0 break-words hover:underline">{r.question}</a> : <span className="min-w-0 break-words">{r.question}</span>}
                    <span className="font-semibold">{r.n}</span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </>
      )}

      <section className="mt-10">
        <h2 className="text-lg font-bold">Cost and limit</h2>
        <div className="mt-2 grid gap-8 border-y border-line bg-white px-4 py-5 md:grid-cols-2">
          <div>
            <h3 className="font-semibold">Monthly limit</h3>
            <label className="mt-3 block text-sm">Stop using AI after this many dollars
              <input type="number" min={0} step={1} value={limitUsd} onChange={(e) => setLimit(Math.max(0, e.target.valueAsNumber || 0))} className={field} />
            </label>
            <p className="mt-3">Your questions this month have cost {usd(spent)}.</p>
            <p className="mt-1 text-sm text-slate">
              {limitNote ? limitNote : spent >= limitUsd ? "The limit is reached, so the assistant now quotes the guides word for word, which costs nothing." : "At the limit the assistant keeps working by quoting the guides word for word, which costs nothing. Set it to 0 to try that."}
            </p>
          </div>
          <CostEstimate />
        </div>
      </section>

      <section id="tickets" className="mt-10 scroll-mt-36">
        <h2 className="text-lg font-bold">Tickets from the chat</h2>
        {tickets.length === 0 ? (
          <p className="mt-2 border-y border-line bg-white px-4 py-5">No tickets yet. In the chat, ask something the guides don’t cover and choose “Send this to a person”.</p>
        ) : (
          <ul className="mt-2 divide-y divide-line border-y border-line bg-white">
            {tickets.map((t) => (
              <li key={t.number} className="px-4 py-4">
                <div className="flex justify-between gap-4">
                  <p className="min-w-0 font-semibold break-words">{t.subject}</p>
                  {t.priority === "Urgent" && <span className="h-fit rounded bg-door px-2 py-0.5 text-sm font-semibold text-white">Urgent</span>}
                </div>
                <p className="text-sm text-slate">{t.number}, sorted as {t.topic}, sent to the {t.assignee}. From {t.requester.name}, {t.requester.company}.</p>
                <details className="mt-2 text-sm">
                  <summary className="w-fit cursor-pointer font-medium text-door">Conversation</summary>
                  <dl className="mt-2 space-y-2">
                    {t.conversation.map((l, i) => (
                      <div key={i}><dt className="text-slate">{l.from === "user" ? t.requester.name : "Assistant"}</dt><dd className="break-words whitespace-pre-line">{l.text}</dd></div>
                    ))}
                  </dl>
                </details>
                <details className="mt-1 text-sm">
                  <summary className="w-fit cursor-pointer font-medium text-door">Data for Zapier or n8n</summary>
                  <pre className="mt-2 overflow-x-auto bg-wall p-3 text-xs">{JSON.stringify(t, null, 2)}</pre>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
