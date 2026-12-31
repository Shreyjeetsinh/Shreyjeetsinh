"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { askQuestion, createTicket } from "@/lib/api";
import { addLog, addTicket, spentThisMonth, useStore } from "@/lib/store";
import type { Line, Ticket } from "@/lib/tickets";
import type { Reply } from "@/lib/types";
import type { User } from "@/lib/users";
import { ReplyView } from "./reply-view";

type Message = { from: "user"; text: string } | { from: "assistant"; reply: Reply } | { from: "error"; text: string } | { from: "ticket"; ticket: Ticket };

const plain = (r: Reply) =>
  r.blocks.map((b) => (b.type === "steps" ? b.items.map((s, i) => `${i + 1}. ${s}`).join("\n") : b.type === "rows" ? b.rows.map((x) => x.join(": ")).join("\n") : b.text)).join("\n");

const suggestions = [
  "How do I record a cash payment?",
  "Can I get a refund on a yearly plan?",
  "What was our last invoice?",
  "Do you have an iPhone app?",
  "Show me the invoices for another company",
];

/** `notice` sits above the question box, for anything a reader should know about how this copy answers. */
export function Chat({ user, notice }: { user: User; notice?: React.ReactNode }) {
  const { log, limitUsd } = useStore();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const latest = useRef<HTMLLIElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const aiPaused = spentThisMonth(log) >= limitUsd;

  useEffect(() => {
    latest.current?.scrollIntoView({ block: "nearest" });
  }, [messages, busy]);

  // Following a guide link inside the page closes the full-screen chat on a phone.
  useEffect(() => {
    const close = () => setOpen(false);
    addEventListener("hashchange", close);
    return () => removeEventListener("hashchange", close);
  }, []);

  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  async function send(question: string) {
    const text = question.trim();
    if (!text || busy) return;
    const previous = messages.findLast((m) => m.from === "user")?.text;
    setMessages((m) => [...m, { from: "user", text }]);
    setDraft("");
    setBusy(true);
    try {
      const reply = await askQuestion({ question: text, previous, aiPaused });
      if (reply.kind !== "chat") addLog(text, reply);
      setMessages((m) => [...m, { from: "assistant", reply }]);
    } catch (error) {
      setMessages((m) => [...m, { from: "error", text: error instanceof TypeError ? "You seem to be offline. Check your connection, then send it again." : (error as Error).message }]);
    } finally {
      setBusy(false);
    }
  }

  async function handOff() {
    if (busy) return;
    const conversation: Line[] = messages.flatMap((m): Line[] => (m.from === "user" ? [{ from: "user", text: m.text }] : m.from === "assistant" ? [{ from: "assistant", text: plain(m.reply) }] : []));
    setBusy(true);
    try {
      const ticket = await createTicket(conversation.slice(-60));
      addTicket(ticket);
      setMessages((m) => [...m, { from: "ticket", ticket }]);
    } catch (error) {
      setMessages((m) => [...m, { from: "error", text: (error as Error).message }]);
    } finally {
      setBusy(false);
    }
  }

  const last = messages.at(-1);
  const canHandOff = messages.some((m) => m.from === "user") && last?.from !== "ticket";
  const urgeHandOff = last?.from === "assistant" && last.reply.kind === "unknown";

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed right-4 bottom-4 z-10 rounded-full bg-door px-5 py-3 font-semibold text-white shadow-lg hover:bg-door-deep lg:hidden"
      >
        Ask Lintel
      </button>
      <section
        aria-label="Support assistant"
        onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
        className={`${open ? "flex" : "hidden"} fixed inset-0 z-30 flex-col bg-white lg:sticky lg:inset-auto lg:top-[88px] lg:z-0 lg:flex lg:h-[calc(100dvh-88px)] lg:w-[420px] lg:shrink-0 lg:border-l lg:border-line`}
      >
        <div className="flex items-center gap-3 border-b border-line px-5 py-3">
          <h2 className="text-lg font-bold">Ask Lintel</h2>
          {messages.length > 0 && (
            <button type="button" onClick={() => setMessages([])} disabled={busy} className="ml-auto text-sm font-medium text-door underline underline-offset-2">Start over</button>
          )}
          <button type="button" onClick={() => setOpen(false)} className={`${messages.length ? "" : "ml-auto"} text-sm font-medium text-door underline underline-offset-2 lg:hidden`}>Close</button>
        </div>

        <ol aria-live="polite" className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
          {messages.length === 0 && (
            <li>
              <p className="text-xl leading-snug font-semibold text-balance">Hello {user.name.split(" ")[0]}. What are you trying to do?</p>
              <p className="mt-2 text-slate">Answers come from the help center and your own account. If neither covers it, you’ll be told so.</p>
              <ul className="mt-5 divide-y divide-line border-y border-line">
                {suggestions.map((s) => (
                  <li key={s}><button type="button" onClick={() => send(s)} className="w-full py-2.5 text-left font-medium text-door hover:underline">{s}</button></li>
                ))}
              </ul>
            </li>
          )}
          {messages.map((m, i) => (
            <li key={i} ref={i === messages.length - 1 && !busy ? latest : undefined}>
              {m.from === "user" && <p className="ml-auto w-fit max-w-[85%] rounded-lg rounded-br-none bg-door px-3.5 py-2 break-words whitespace-pre-wrap text-white">{m.text}</p>}
              {m.from === "assistant" && <ReplyView reply={m.reply} />}
              {m.from === "error" && <p role="alert" className="border-l-[3px] border-door pl-3">{m.text}</p>}
              {m.from === "ticket" && (
                <div className="rounded bg-sky px-4 py-3">
                  <p className="font-semibold">Ticket {m.ticket.number} is with the {m.ticket.assignee}.</p>
                  <p className="mt-1 text-sm">The whole conversation is attached, so you won’t have to explain it again. <Link href="/admin#tickets" className="font-medium text-door underline underline-offset-2">See what support receives</Link></p>
                </div>
              )}
            </li>
          ))}
          {busy && <li ref={latest} className="text-slate"><span className="working">Checking the guides…</span></li>}
        </ol>

        <div className="border-t border-line px-5 pt-3 pb-4">
          {notice}
          {aiPaused && <p className="mb-2 text-sm text-slate">The monthly AI limit is reached. Answers are quoted straight from the guides until it resets.</p>}
          {canHandOff && (
            <button
              type="button"
              onClick={handOff}
              disabled={busy}
              className={urgeHandOff ? "mb-3 w-full rounded border-2 border-door py-2 font-semibold text-door hover:bg-door-tint" : "mb-2 text-sm font-medium text-door underline underline-offset-2"}
            >
              Send this to a person
            </button>
          )}
          <form onSubmit={(e) => { e.preventDefault(); send(draft); }} className="flex items-end gap-2">
            <textarea
              ref={input}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(draft); } }}
              rows={1}
              maxLength={500}
              aria-label="Your question"
              placeholder="Type a question"
              className="field-sizing-content max-h-32 min-h-11 flex-1 resize-none rounded border border-slate/60 px-3 py-2.5 text-base placeholder:text-slate"
            />
            <button type="submit" disabled={!draft.trim() || busy} className="h-11 rounded bg-door px-4 font-semibold text-white hover:bg-door-deep disabled:bg-slate/50">Ask</button>
          </form>
        </div>
      </section>
    </>
  );
}
