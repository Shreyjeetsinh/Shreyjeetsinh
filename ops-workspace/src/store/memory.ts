import { addDays, daysBetween, weekStart } from "../core/dates.ts";
import { limits } from "../core/limits.ts";
import type { Review } from "../core/review.ts";
import type { Activity, Counts, Customer, Gap, Invoice, ItemState, Job, Performance, Rows, Source, Store, SyncRun, Ticket, Trace, TraceSet } from "../core/types.ts";
import { sources } from "../core/types.ts";

type Kept<T> = T & { syncedAt: string };

/** Stands in for PostgreSQL when the demo runs as one page. The same tests run against both. */
export class MemoryStore implements Store {
  private tables = { crm: new Map<string, Kept<Customer>>(), jobs: new Map<string, Kept<Job>>(), invoicing: new Map<string, Kept<Invoice>>(), support: new Map<string, Kept<Ticket>>() };
  private state = new Map<string, ItemState>();
  private log: Activity[] = [];
  private syncs: SyncRun[] = [];
  private kept = new Map<string, Review>();

  async upsert<S extends Source>(source: S, rows: Rows[S][], at: string): Promise<Counts> {
    const table = this.tables[source] as unknown as Map<string, Kept<Rows[S]>>;
    const counts = { added: 0, changed: 0, same: 0, older: 0 };
    for (const row of rows) {
      const kept = table.get(row.id);
      const diff = kept ? Date.parse(row.updatedAt) - Date.parse(kept.updatedAt) : 1;
      if (diff > 0) table.set(row.id, { ...row, syncedAt: at });
      else if (diff === 0) kept!.syncedAt = at;
      counts[!kept ? "added" : diff > 0 ? "changed" : diff === 0 ? "same" : "older"]++;
    }
    return counts;
  }

  private name = (id: string) => this.tables.crm.get(id)?.name ?? id;
  private finished = () => [...this.tables.jobs.values()].filter((j) => j.status === "finished");
  private firstInvoice(jobId: string) {
    return [...this.tables.invoicing.values()].filter((i) => i.jobId === jobId).sort((a, b) => a.issuedOn.localeCompare(b.issuedOn) || a.id.localeCompare(b.id))[0];
  }
  private unbilled(today: string) {
    return this.finished().filter((j) => j.finishedOn! <= addDays(today, -limits.unbilledAfterDays) && !this.firstInvoice(j.id));
  }
  private breakdowns(customerId: string, since: string) {
    return this.finished().filter((j) => j.customerId === customerId && j.kind === "breakdown" && j.finishedOn! >= since).sort((a, b) => b.finishedOn!.localeCompare(a.finishedOn!) || b.id.localeCompare(a.id));
  }

  async gaps(today: string): Promise<Gap[]> {
    const gaps: Gap[] = this.unbilled(today).map((j) => ({
      key: `unbilled:${j.id}`, rule: "unbilled", customer: this.name(j.customerId), days: daysBetween(j.finishedOn!, today), amount: j.value,
      left: { id: j.id, date: j.finishedOn! }, right: null, detail: j.kind,
    }));
    const tickets = [...this.tables.support.values()].filter((t) => t.status === "open");
    for (const i of this.tables.invoicing.values()) {
      if (i.status !== "sent" || i.dueOn >= today) continue;
      const t = tickets.filter((t) => t.customerId === i.customerId && t.priority === "urgent").sort((a, b) => a.openedOn.localeCompare(b.openedOn) || a.id.localeCompare(b.id))[0];
      if (t) gaps.push({ key: `chasing:${i.id}`, rule: "chasing", customer: this.name(i.customerId), days: daysBetween(i.dueOn, today), amount: i.amount, left: { id: i.id, date: i.dueOn }, right: { id: t.id, date: t.openedOn }, detail: t.subject });
    }
    for (const c of this.tables.crm.values()) {
      if (!c.renewsOn || c.renewsOn < today || c.renewsOn > addDays(today, limits.renewalWithinDays)) continue;
      const bad = this.breakdowns(c.id, addDays(today, -limits.renewalLookbackDays));
      if (bad.length >= limits.renewalBreakdowns)
        gaps.push({ key: `renewal:${c.id}:${c.renewsOn}`, rule: "renewal", customer: c.name, days: daysBetween(today, c.renewsOn), amount: c.contractValue, left: { id: c.id, date: c.renewsOn }, right: { id: bad[0]!.id, date: bad[0]!.finishedOn! }, detail: String(bad.length) });
    }
    const booked = new Set([...this.tables.jobs.values()].map((j) => j.ticketId));
    for (const t of tickets)
      if (t.visitPromised && !booked.has(t.id))
        gaps.push({ key: `promised:${t.id}`, rule: "promised", customer: this.name(t.customerId), days: daysBetween(t.visitPromised, today), amount: null, left: { id: t.id, date: t.visitPromised }, right: null, detail: t.subject });
    return gaps.sort((a, b) => a.key.localeCompare(b.key, "en"));
  }

  private pairs(today: string, back: number) {
    const to = addDays(today, -30 * back), from = addDays(to, -30);
    return this.finished().map((job) => ({ job, invoice: this.firstInvoice(job.id) })).filter((p) => p.invoice && p.invoice.issuedOn > from && p.invoice.issuedOn <= to) as { job: Kept<Job>; invoice: Kept<Invoice> }[];
  }

  async performance(today: string): Promise<Performance> {
    const median = (back: number) => {
      const days = this.pairs(today, back).map((p) => daysBetween(p.job.finishedOn!, p.invoice.issuedOn)).sort((a, b) => a - b);
      return days.length ? (days[Math.floor((days.length - 1) / 2)]! + days[Math.ceil((days.length - 1) / 2)]!) / 2 : null;
    };
    const late = this.unbilled(today);
    const first = addDays(weekStart(today), -7 * (limits.weeks - 1));
    const weeks = Array.from({ length: limits.weeks }, (_, i) => ({ start: addDays(first, i * 7), invoiced: 0, waiting: 0, invoicedJobs: 0, waitingJobs: 0 }));
    for (const j of this.finished()) {
      const week = weeks.find((w) => w.start === weekStart(j.finishedOn!));
      if (!week) continue;
      const side = this.firstInvoice(j.id) ? "invoiced" : "waiting";
      week[side] += j.value;
      week[`${side}Jobs`]++;
    }
    const since = addDays(today, -limits.repeatLookbackDays);
    const repeats = [...this.tables.crm.values()].map((c) => ({ customer: c.name, breakdowns: this.breakdowns(c.id, since).length })).filter((r) => r.breakdowns >= limits.repeatBreakdowns);
    return {
      waiting: { count: late.length, amount: late.reduce((sum, j) => sum + j.value, 0) },
      daysToInvoice: { now: median(0), before: median(1) },
      repeats: repeats.sort((a, b) => b.breakdowns - a.breakdowns || a.customer.localeCompare(b.customer, "en")),
      weeks,
    };
  }

  async trace(set: TraceSet, today: string): Promise<Trace[]> {
    const since = addDays(today, -limits.repeatLookbackDays);
    const jobs =
      set.of === "waiting" ? this.unbilled(today)
      : set.of === "daysToInvoice" ? this.pairs(today, 0).map((p) => p.job)
      : set.of === "week" ? this.finished().filter((j) => weekStart(j.finishedOn!) === set.start)
      : [...this.tables.crm.keys()].flatMap((id) => { const b = this.breakdowns(id, since); return b.length >= limits.repeatBreakdowns ? b : []; }) as Kept<Job>[];
    return jobs.sort((a, b) => b.finishedOn!.localeCompare(a.finishedOn!) || b.id.localeCompare(a.id)).map((j) => {
      const i = this.firstInvoice(j.id);
      return {
        id: j.id, customer: this.name(j.customerId), kind: j.kind, finishedOn: j.finishedOn!, value: j.value, updatedAt: j.updatedAt, syncedAt: j.syncedAt,
        invoice: i ? { id: i.id, issuedOn: i.issuedOn, updatedAt: i.updatedAt, syncedAt: i.syncedAt } : null,
      };
    });
  }

  async job(id: string): Promise<Job | null> {
    const kept = this.tables.jobs.get(id);
    if (!kept) return null;
    const { syncedAt: _, ...job } = kept;
    return job;
  }
  async customer(id: string): Promise<Customer | null> {
    const kept = this.tables.crm.get(id);
    if (!kept) return null;
    const { syncedAt: _, ...customer } = kept;
    return customer;
  }
  async reviews() { return [...this.kept.values()].sort((a, b) => a.jobId.localeCompare(b.jobId, "en")).map((r) => structuredClone(r)); }
  async saveReview(review: Review, activity: Omit<Activity, "key"> | null) {
    if ((this.kept.get(review.jobId)?.version ?? 0) !== review.version) return false;
    this.kept.set(review.jobId, { ...structuredClone(review), version: review.version + 1 });
    if (activity) this.log.push({ key: `unbilled:${review.jobId}`, ...activity });
    return true;
  }
  async states() { return new Map(this.state); }
  async setState(key: string, state: Partial<ItemState>, activity: Omit<Activity, "key">) {
    this.state.set(key, { owner: null, done: false, ...this.state.get(key), ...state });
    this.log.push({ key, ...activity });
  }
  async activity() { return [...this.log]; }
  async addRun(run: SyncRun) { this.syncs.unshift(run); }
  async runs(limit: number) { return this.syncs.slice(0, limit); }
  async failing() { return sources.filter((s) => this.syncs.find((r) => r.source === s)?.ok === false); }
  async lastGood() {
    const last: Partial<Record<Source, string>> = {};
    for (const s of sources) { const run = this.syncs.find((r) => r.source === s && r.ok); if (run) last[s] = run.at; }
    return last;
  }
}
