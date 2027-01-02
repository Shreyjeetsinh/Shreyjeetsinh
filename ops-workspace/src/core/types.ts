import type { Review } from "./review.ts";

export const sources = ["crm", "jobs", "invoicing", "support"] as const;
export type Source = (typeof sources)[number];
export const sourceName: Record<Source, string> = { crm: "CRM", jobs: "Field jobs", invoicing: "Invoicing", support: "Support desk" };

/** Dates are YYYY-MM-DD, times are ISO strings, money is in cents. */
type Synced = { id: string; updatedAt: string };
export type Customer = Synced & { name: string; renewsOn: string | null; contractValue: number; plan: "none" | "callouts" };
export type Job = Synced & {
  customerId: string; ticketId: string | null; kind: "service" | "breakdown" | "repair"; status: "booked" | "finished";
  bookedFor: string; finishedOn: string | null; engineer: string | null; value: number; note: string | null;
};
export type Invoice = Synced & { customerId: string; jobId: string | null; status: "draft" | "sent" | "paid"; issuedOn: string; dueOn: string; amount: number };
export type Ticket = Synced & { customerId: string; subject: string; priority: "urgent" | "normal"; status: "open" | "closed"; openedOn: string; visitPromised: string | null };
export type Rows = { crm: Customer; jobs: Job; invoicing: Invoice; support: Ticket };

export type Counts = { added: number; changed: number; same: number; older: number };
export type SyncRun = Counts & { source: Source; at: string; ok: boolean; attempts: number; rejected: { id: string; why: string }[]; error: string | null };

export const rules = ["unbilled", "chasing", "renewal", "promised"] as const;
export type Rule = (typeof rules)[number];

/** Work that no single tool can show, because it sits between two of them. */
export type Gap = {
  key: string; rule: Rule; customer: string; days: number; amount: number | null;
  left: { id: string; date: string };
  right: { id: string; date: string } | null;
  detail: string;
};
export type ItemState = { owner: string | null; done: boolean };
export type Activity = { key: string; at: string; who: string; what: string };
export type Item = Gap & ItemState & { history: Omit<Activity, "key">[] };

export type Week = { start: string; invoiced: number; waiting: number; invoicedJobs: number; waitingJobs: number };
export type Performance = {
  waiting: { count: number; amount: number };
  daysToInvoice: { now: number | null; before: number | null };
  repeats: { customer: string; breakdowns: number }[];
  weeks: Week[];
};

/** The records behind a figure, with their origin. */
export type Trace = {
  id: string; customer: string; kind: Job["kind"]; finishedOn: string; value: number | null; updatedAt: string; syncedAt: string;
  invoice: { id: string; issuedOn: string; updatedAt: string; syncedAt: string } | null;
};
export type TraceSet = { of: "waiting" } | { of: "daysToInvoice" } | { of: "repeats" } | { of: "week"; start: string };

export type User = { id: string; name: string; role: string; money: boolean };

export interface Store {
  upsert<S extends Source>(source: S, rows: Rows[S][], at: string): Promise<Counts>;
  gaps(today: string): Promise<Gap[]>;
  performance(today: string): Promise<Performance>;
  trace(set: TraceSet, today: string): Promise<Trace[]>;
  job(id: string): Promise<Job | null>;
  customer(id: string): Promise<Customer | null>;
  reviews(): Promise<Review[]>;
  /** Saves only if nobody saved since `review.version` was read. Returns false otherwise. */
  saveReview(review: Review, activity: Omit<Activity, "key"> | null): Promise<boolean>;
  states(): Promise<Map<string, ItemState>>;
  setState(key: string, state: Partial<ItemState>, activity: Omit<Activity, "key">): Promise<void>;
  activity(): Promise<Activity[]>;
  addRun(run: SyncRun): Promise<void>;
  runs(limit: number): Promise<SyncRun[]>;
  /** Tools whose latest read failed. */
  failing(): Promise<Source[]>;
  lastGood(): Promise<Partial<Record<Source, string>>>;
}
