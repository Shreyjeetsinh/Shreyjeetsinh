import { z } from "zod";
import type { Context } from "./api.ts";
import { Refused } from "./refused.ts";
import { amountOf, blockers, coverWhy, planName, priceList, readNote, stateOf, totalOf, tricks, unused, type Line, type LineState, type Review } from "./review.ts";
import { syncTool } from "./sync.ts";
import { ToolOffline } from "./tools.ts";
import type { Activity, Gap } from "./types.ts";

const version = z.int().min(1);
const line = z.int();
const quantity = z.number().positive().max(1000);
export const edit = z.discriminatedUnion("action", [
  z.object({ action: z.literal("quantity"), version, line, quantity }),
  z.object({ action: z.literal("cover"), version, line, covered: z.boolean() }),
  z.object({ action: z.literal("remove"), version, line }),
  z.object({ action: z.literal("add"), version, code: z.enum(priceList.map((p) => p.code)), quantity }),
  z.object({ action: z.literal("read"), version, trick: z.enum(tricks).optional() }),
  z.object({ action: z.literal("approve"), version, silent: z.boolean().optional() }),
]);

export type ReviewJob = {
  jobId: string; customer: string; kind: string; finishedOn: string; days: number; engineer: string | null; plan: string;
  version: number; status: Review["status"]; note: string; noteChanged: boolean; problem: string | null; unused: string[]; invoice: string | null;
  lines: (Omit<Line, "price"> & { price: number | null; amount: number | null; state: LineState })[];
  blockers: number; total: number | null; estimate: number | null; history: Omit<Activity, "key">[];
};

/** Reads the note of every waiting job that has no review yet. Safe to run from two places at once. */
async function readNew({ store, reader }: Context, gaps: Gap[]) {
  const known = new Set((await store.reviews()).map((r) => r.jobId));
  for (const gap of gaps.filter((g) => g.rule === "unbilled" && !known.has(g.left.id))) {
    const job = (await store.job(gap.left.id))!;
    const customer = await store.customer(job.customerId);
    await store.saveReview({ jobId: job.id, version: 0, status: "open", invoice: null, ...(await readNote(reader, job, customer?.plan ?? "none")) }, null);
  }
}

/** Waiting jobs first, oldest on top, then those already invoiced from here. Amounts are left out for roles that may not see them. */
export async function reviewList(context: Context): Promise<ReviewJob[]> {
  const { store, user, today } = context;
  const gaps = await store.gaps(today);
  await readNew(context, gaps);
  const [reviews, activity] = await Promise.all([store.reviews(), store.activity()]);
  const waiting = new Set(gaps.filter((g) => g.rule === "unbilled").map((g) => g.left.id));
  const money = (n: number) => (user.money ? n : null);
  const jobs = await Promise.all(
    // A job that was invoiced somewhere else drops off. One we are still sending stays until it's settled.
    reviews.filter((r) => waiting.has(r.jobId) || r.status !== "open").map(async (r): Promise<ReviewJob> => {
      const job = (await store.job(r.jobId))!;
      const customer = await store.customer(job.customerId);
      return {
        jobId: r.jobId, customer: customer?.name ?? job.customerId, kind: job.kind, finishedOn: job.finishedOn!, days: Math.round((Date.parse(today) - Date.parse(job.finishedOn!)) / 86_400_000),
        engineer: job.engineer, plan: planName[customer?.plan ?? "none"], version: r.version, status: r.status, note: r.note, noteChanged: r.status === "open" && (job.note ?? "") !== r.note,
        problem: r.problem, unused: unused(r), invoice: r.invoice, blockers: blockers(r), total: money(totalOf(r)), estimate: money(job.value),
        lines: r.lines.map((l) => ({ ...l, price: money(l.price), amount: money(amountOf(l)), state: stateOf(l) })),
        history: activity.filter((a) => a.key === `unbilled:${r.jobId}`).map(({ key: _, ...rest }) => rest),
      };
    }),
  );
  return jobs.sort((a, b) => Number(a.status === "invoiced") - Number(b.status === "invoiced") || b.days - a.days || a.jobId.localeCompare(b.jobId, "en"));
}

export async function changeReview(context: Context, jobId: string, input: z.infer<typeof edit>): Promise<ReviewJob> {
  const { store, tools, reader, user } = context;
  const review = (await store.reviews()).find((r) => r.jobId === jobId);
  if (!review) throw new Refused(404, "There's no review for that job.");
  const clash = () => new Refused(409, "Someone changed this a moment ago. Here is the latest. Please check it and try again.");
  if (review.version !== input.version) throw clash();
  if (review.status === "invoiced") throw new Refused(409, `This job is already on draft ${review.invoice}.`);
  if (review.status === "sending" && input.action !== "approve") throw new Refused(409, "This invoice is locked until Invoicing answers. Press Try again.");
  if (!user.money && input.action !== "quantity") throw new Refused(403, "Your role can answer how many, but can't change or approve an invoice.");

  const save = async (what: string) => {
    if (!(await store.saveReview(review, { at: new Date().toISOString(), who: user.name, what }))) throw clash();
    review.version++;
  };
  const shown = async () => (await reviewList(context)).find((j) => j.jobId === jobId)!;
  const pick = () => {
    const found = "line" in input && review.lines.find((l) => l.id === input.line);
    if (!found) throw new Refused(404, "That line is gone.");
    if (found.refused && input.action !== "remove") throw new Refused(409, "That line was refused. Leave it out, or add it by hand.");
    return found;
  };

  if (input.action === "approve") {
    if (review.status === "open") {
      const job = (await store.job(jobId))!;
      if (!(await store.gaps(context.today)).some((g) => g.key === `unbilled:${jobId}`)) throw new Refused(409, "This job already has an invoice.");
      if ((job.note ?? "") !== review.note) throw new Refused(409, "The engineer changed the note after it was read. Read it again first.");
      if (blockers(review)) throw new Refused(409, "Some lines still need an answer.");
      if (!totalOf(review)) throw new Refused(409, "There's nothing to charge. Mark the job handled on the worklist instead.");
      review.status = "sending";
      await save("approved the invoice");
    }
    // From here the lines can't change. If the reply is lost, the same request ID finds the same draft.
    if (input.silent) tools.silent.next = true;
    const job = (await store.job(jobId))!;
    try {
      const lines = review.lines.map((l) => ({ name: l.name, quantity: l.quantity!, amount: amountOf(l) }));
      review.invoice = (await tools.invoicing.createDraft({ customerId: job.customerId, jobId, amount: totalOf(review), lines, requestId: `review:${jobId}` })).id;
    } catch (e) {
      if (e instanceof ToolOffline) throw new Refused(503, "Invoicing didn't answer, so we can't tell if the draft was saved. The lines are locked. Try again and you'll get one draft, not two.");
      throw e;
    }
    review.status = "invoiced";
    await save(`created draft ${review.invoice}`);
    await syncTool(store, tools, "invoicing", { backoff: context.backoff });
    return shown();
  }

  if (input.action === "read") {
    const job = (await store.job(jobId))!;
    Object.assign(review, await readNote(reader, job, (await store.customer(job.customerId))?.plan ?? "none", input.trick));
    await save(input.trick ? "had the note read again, with a mistake added for the demo" : "had the note read again");
  } else if (input.action === "add") {
    const item = priceList.find((p) => p.code === input.code)!;
    if (review.lines.some((l) => l.code === input.code && !l.refused)) throw new Refused(409, `${item.name} is already on this invoice. Change its quantity instead.`);
    review.lines.push({ id: Math.max(0, ...review.lines.map((l) => l.id)) + 1, code: item.code, name: item.name, unit: item.unit, price: item.price, quantity: input.quantity, quote: null, cover: "charge", refused: false, why: null, by: "person" });
    await save(`added ${input.quantity} × ${item.name}`);
  } else {
    const found = pick();
    if (input.action === "quantity") {
      if (!user.money && stateOf(found) !== "quantity") throw new Refused(403, "Your role can only answer lines that ask how many.");
      const was = found.quantity;
      found.quantity = input.quantity;
      found.by = "person";
      found.why = found.cover === "undecided" ? coverWhy : null;
      await save(`set ${found.name} to ${input.quantity}${was === null ? "" : `, it was ${was}`}`);
    } else if (input.action === "cover") {
      found.why = null;
      found.cover = input.covered ? "covered" : "charge";
      await save(`marked ${found.name} as ${input.covered ? "covered by the contract" : "charged"}`);
    } else {
      review.lines = review.lines.filter((l) => l !== found);
      await save(`left out ${found.name}`);
    }
  }
  return shown();
}
