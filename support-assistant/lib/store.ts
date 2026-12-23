"use client";

import { useSyncExternalStore } from "react";
import { costUsd, defaultModel, estimate } from "./pricing";
import type { Reply } from "./types";
import type { Ticket } from "./tickets";

/**
 * The demo keeps its log in the visitor's own browser, so nobody sees what anyone else typed.
 * In a live product these records go to the customer's own PostgreSQL database.
 */
export type LogEntry = { id: string; at: number; question: string; kind: Reply["kind"]; writer: Reply["writer"]; topic: string; source?: string; costUsd: number; sample?: boolean };

type State = { log: LogEntry[]; tickets: Ticket[]; limitUsd: number };

const KEY = "lintel-demo-v1";
const empty: State = { log: [], tickets: [], limitUsd: 25 };
let state: State | undefined;
const listeners = new Set<() => void>();

function read(): State {
  if (state) return state;
  try {
    state = { ...empty, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    state = empty;
  }
  return state!;
}

function write(next: Partial<State>) {
  state = { ...read(), ...next };
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Private browsing can block storage. The demo still works until the page is closed.
  }
  listeners.forEach((l) => l());
}

export const useStore = () =>
  useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), read, () => empty);

export const addLog = (question: string, reply: Reply) =>
  write({
    log: [
      ...read().log,
      { id: crypto.randomUUID(), at: Date.now(), question, kind: reply.kind, writer: reply.writer, topic: reply.topic, source: reply.sources[0]?.key, costUsd: reply.usage?.costUsd ?? 0 },
    ].slice(-500),
  });
export const addTicket = (ticket: Ticket) => write({ tickets: [ticket, ...read().tickets].slice(0, 50) });
export const setLimit = (limitUsd: number) => write({ limitUsd });
export const clearLog = () => write({ log: [], tickets: [] });

const DAY = 86_400_000;
export const startOfDay = (t: number) => new Date(t).setHours(0, 0, 0, 0);

const sampleQuestions: [weight: number, question: string, topic: string, source?: string][] = [
  [16, "How do I record a cash payment?", "Rent", "record-a-manual-payment#record"],
  [13, "How do I renew a lease?", "Leases", "renew-or-end-a-lease#renew"],
  [12, "How long until rent reaches my bank?", "Rent", "collect-rent-online#payout-time"],
  [10, "How do I invite a teammate?", "Account and team", "invite-your-team#invite"],
  [9, "Where can I download an invoice?", "Billing and contract", "plans-and-invoices#invoices"],
  [8, "How do I assign a repair to a contractor?", "Maintenance", "maintenance-requests#assign"],
  [7, "How do I add a late fee?", "Rent", "late-fees#set-up"],
  [7, "How do I import tenants from Excel?", "Getting started", "import-from-a-spreadsheet#run"],
  [5, "Can I get a refund on a yearly plan?", "Billing and contract", "cancel-and-refunds#refunds"],
  [6, "Do you have an iPhone app?", "General"],
  [4, "Does Lintel connect to QuickBooks?", "Setup and import"],
  [3, "Can tenants pay with Apple Pay?", "Rent and payments"],
  [2, "Can I set up two owners for one property?", "Setup and import"],
];

/** Two weeks of made-up questions, the same on every visit, so the admin page has something to show. */
export function sampleLog(now: number): LogEntry[] {
  let seed = 20261223;
  const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const bag = sampleQuestions.flatMap((q) => Array<typeof q>(q[0]).fill(q));
  const today = startOfDay(now);
  return Array.from({ length: 14 }, (_, i) => 14 - i).flatMap((ago) => {
    const at = today - ago * DAY;
    const weekend = [0, 6].includes(new Date(at).getDay());
    return Array.from({ length: Math.round((weekend ? 9 : 27) + random() * 9) }, (_, i): LogEntry => {
      const [, question, topic, source] = bag[Math.floor(random() * bag.length)];
      return {
        id: `sample-${ago}-${i}`,
        at: at + (8 + random() * 10) * 3_600_000,
        question,
        topic,
        source,
        kind: source ? "answered" : "unknown",
        writer: source ? "ai" : "app",
        costUsd: costUsd(defaultModel, estimate.input * (0.8 + random() * 0.4), estimate.output * (0.6 + random() * 0.8)),
        sample: true,
      };
    });
  });
}

/** AI spend this calendar month, counting only this visitor's real questions. */
export const spentThisMonth = (log: LogEntry[], now = Date.now()) => {
  const d = new Date(now);
  const from = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  return log.filter((e) => e.at >= from).reduce((a, e) => a + e.costUsd, 0);
};
