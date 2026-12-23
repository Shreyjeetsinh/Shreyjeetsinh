"use client";

import { useState } from "react";
import { users } from "@/lib/users";

type Case = { id: number; group: string; question: string; as?: string };
type Result = { problem?: string; kind: string; writer: string; answer: string };

const kinds: Record<string, string> = { answered: "Answered", account: "Account data", unknown: "Said it doesn’t know", refused: "Refused" };

export function Tests({ cases }: { cases: Case[] }) {
  const [results, setResults] = useState<Record<number, Result>>({});
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string>();

  const done = cases.filter((c) => results[c.id]);
  const passed = done.filter((c) => !results[c.id].problem).length;

  async function run() {
    setRunning(true);
    setError(undefined);
    setResults({});
    const queue = [...cases];
    const worker = async () => {
      for (let c = queue.shift(); c; c = queue.shift()) {
        const id = c.id;
        const response = await fetch("/api/eval", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error ?? "The tests stopped. Run them again.");
        setResults((r) => ({ ...r, [id]: data }));
      }
    };
    try {
      await Promise.all([worker(), worker(), worker(), worker()]);
    } catch (e) {
      queue.length = 0;
      setError(e instanceof TypeError ? "You seem to be offline. Check your connection, then run the tests again." : (e as Error).message);
    } finally {
      setRunning(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-8 md:px-8">
      <h1 className="text-3xl font-bold tracking-tight">Answer tests</h1>
      <p className="mt-2 max-w-prose text-slate">
        {cases.length} fixed questions, each with the guide or the refusal it should get. They run through the same code as the chat, so a change to a guide or a model can be checked before it reaches anyone.
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-4">
        <button type="button" onClick={run} disabled={running} className="rounded bg-door px-5 py-2.5 font-semibold text-white hover:bg-door-deep disabled:bg-slate/60">
          {running ? "Running…" : done.length ? "Run the tests again" : "Run the tests"}
        </button>
        <p role="status" className="text-lg font-semibold">{done.length > 0 && `${passed} of ${done.length} passed`}</p>
      </div>
      {error && <p role="alert" className="mt-4 border-l-[3px] border-door pl-3">{error}</p>}

      {[...new Set(cases.map((c) => c.group))].map((group) => (
        <section key={group} className="mt-9">
          <h2 className="text-lg font-bold">{group}</h2>
          <ul className="mt-2 divide-y divide-line border-y border-line bg-white">
            {cases.filter((c) => c.group === group).map((c) => {
              const r = results[c.id];
              const person = users.find((u) => u.id === c.as);
              return (
                <li key={c.id} className="px-4 py-3">
                  <div className="flex items-baseline justify-between gap-4">
                    <p className="font-medium">{c.question}</p>
                    <span className={`shrink-0 text-sm font-semibold ${!r ? "text-slate" : r.problem ? "text-door" : "text-moss"}`}>{!r ? "Not run" : r.problem ? "✕ Failed" : "✓ Passed"}</span>
                  </div>
                  {person && <p className="text-sm text-slate">Asked as {person.name}, {person.role}, {person.company}</p>}
                  {r && (
                    <details className="mt-1 text-sm">
                      <summary className="w-fit cursor-pointer text-slate">{r.problem ?? kinds[r.kind] ?? r.kind}</summary>
                      <p className="mt-1 max-w-prose">{r.answer}</p>
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </main>
  );
}
