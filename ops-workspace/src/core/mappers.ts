import { z } from "zod";
import type { Rows, Source } from "./types.ts";

/** Each tool names and shapes things its own way. These turn their records into ours, or say why one can't be used. */
const date = z.iso.date();
const time = z.iso.datetime();

const crm = z
  .object({ company_id: z.string(), company_name: z.string().min(1), renewal: z.object({ on: date.nullable(), amount_cents: z.int() }), plan: z.enum(["BASIC", "CALLOUT_COVER"]), modified: z.int() })
  .transform((r) => ({ id: r.company_id, name: r.company_name, renewsOn: r.renewal.on, contractValue: r.renewal.amount_cents, plan: r.plan === "CALLOUT_COVER" ? ("callouts" as const) : ("none" as const), updatedAt: new Date(r.modified).toISOString() }));

const kinds = { PM: "service", BD: "breakdown", RP: "repair" } as const;
const jobs = z
  .object({
    ref: z.string(), account: z.string().min(1, "no customer"), desk_ref: z.string().optional(), type: z.enum(["PM", "BD", "RP"]), state: z.enum(["PLANNED", "DONE"]),
    visit_day: date, done_day: date.optional(), tech: z.string().optional(), price: z.number(), remarks: z.string().max(4000).optional(), last_edit: time,
  })
  .refine((r) => r.state !== "DONE" || r.done_day, "finished, but has no finish date")
  .transform((r) => ({
    id: r.ref, customerId: r.account, ticketId: r.desk_ref ?? null, kind: kinds[r.type], status: r.state === "DONE" ? ("finished" as const) : ("booked" as const),
    bookedFor: r.visit_day, finishedOn: r.done_day ?? null, engineer: r.tech ?? null, value: Math.round(r.price * 100), note: r.remarks ?? null, updatedAt: r.last_edit,
  }));

const invoicing = z
  .object({
    number: z.string(), customer: z.string({ error: "no customer" }).min(1, "no customer"), job_reference: z.string().nullable(), status: z.enum(["draft", "sent", "paid"]),
    issued: date, due: date, total: z.int(), updated_at: time,
  })
  .transform((r) => ({ id: r.number, customerId: r.customer, jobId: r.job_reference, status: r.status, issuedOn: r.issued, dueOn: r.due, amount: r.total, updatedAt: r.updated_at }));

const support = z
  .object({ id: z.string(), org: z.string(), title: z.string(), urgent: z.boolean(), closed: z.boolean(), created: date, promised_visit: date.nullable(), updated: time })
  .transform((r) => ({
    id: r.id, customerId: r.org, subject: r.title, priority: r.urgent ? ("urgent" as const) : ("normal" as const), status: r.closed ? ("closed" as const) : ("open" as const),
    openedOn: r.created, visitPromised: r.promised_visit, updatedAt: r.updated,
  }));

const schemas = { crm, jobs, invoicing, support };
const idField = { crm: "company_id", jobs: "ref", invoicing: "number", support: "id" };

export function mapBatch<S extends Source>(source: S, raw: unknown[]) {
  const rows: Rows[S][] = [];
  const rejected: { id: string; why: string }[] = [];
  for (const record of raw) {
    const result = schemas[source].safeParse(record);
    if (result.success) rows.push(result.data as Rows[S]);
    else {
      const issue = result.error.issues[0]!;
      const why = issue.code === "custom" || issue.message === "no customer" ? issue.message : `${issue.path.join(".")}: ${issue.message}`;
      rejected.push({ id: String((record as Record<string, unknown> | null)?.[idField[source]] ?? "unknown"), why });
    }
  }
  return { rows, rejected };
}
