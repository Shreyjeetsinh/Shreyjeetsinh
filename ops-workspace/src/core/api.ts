import { z } from "zod";
import type { SampleTools } from "./sample.ts";
import { users } from "./sample.ts";
import { save, syncTool } from "./sync.ts";
import { ToolOffline } from "./tools.ts";
import { sources, type Item, type Store, type Trace, type TraceSet, type User } from "./types.ts";

export type Reply = { status: number; body: unknown };
export type Call = { method: string; path: string; query?: Record<string, string | undefined>; body?: unknown };
export type Context = { store: Store; tools: SampleTools; user: User; today: string; backoff?: number };

class Refused extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const change = z.discriminatedUnion("action", [
  z.object({ action: z.literal("assign"), owner: z.enum(users.map((u) => u.id)).nullable() }),
  z.object({ action: z.literal("done"), note: z.string().trim().max(300).default("") }),
  z.object({ action: z.literal("reopen") }),
]);
const demo = z.object({ what: z.enum(["offline", "online", "again", "late"]) });
const sourceParam = z.enum(sources);

const nameOf = (id: string) => users.find((u) => u.id === id)!.name;

/** What this person may see. Amounts and invoice problems are removed here, on the server, and never sent. */
async function worklist({ store, user, today }: Context): Promise<Item[]> {
  const [gaps, states, activity] = await Promise.all([store.gaps(today), store.states(), store.activity()]);
  return gaps
    .filter((gap) => user.money || gap.rule !== "chasing")
    .map((gap) => ({
      ...gap,
      amount: user.money ? gap.amount : null,
      ...(states.get(gap.key) ?? { owner: null, done: false }),
      history: activity.filter((a) => a.key === gap.key).map(({ key: _, ...rest }) => rest),
    }));
}

async function find(context: Context, key: string) {
  const item = (await worklist(context)).find((i) => i.key === key);
  if (!item) throw new Refused(404, "That item is no longer on the list.");
  return item;
}

/** The whole API. Express calls it on the server, and the one-page demo calls it in the browser. */
export async function handle(call: Call, context: Context): Promise<Reply> {
  try {
    return { status: 200, body: await route(call, context) };
  } catch (e) {
    if (e instanceof Refused) return { status: e.status, body: { error: e.message } };
    if (e instanceof z.ZodError) return { status: 400, body: { error: "That request isn't valid." } };
    throw e;
  }
}

async function route({ method, path, query = {}, body }: Call, context: Context): Promise<unknown> {
  const { store, tools, user, today } = context;
  const now = () => new Date().toISOString();
  const [area, id, verb] = path.split("/").filter(Boolean).map(decodeURIComponent);
  const is = (m: string, a: string, v?: string) => method === m && area === a && verb === v;

  if (is("GET", "me") && !id) return { user, users };

  if (is("GET", "worklist") && !id) return { items: await worklist(context), lastGood: await store.lastGood(), offline: await store.failing() };

  if (is("POST", "worklist") && id) {
    const input = change.parse(body);
    const item = await find(context, id);
    if (input.action === "assign") {
      const what = input.owner ? `gave this to ${input.owner === user.id ? "themselves" : nameOf(input.owner)}` : "removed the owner";
      await store.setState(item.key, { owner: input.owner }, { at: now(), who: user.name, what });
    } else {
      const what = input.action === "reopen" ? "put this back on the list" : input.note ? `marked this handled: ${input.note}` : "marked this handled";
      await store.setState(item.key, { done: input.action === "done" }, { at: now(), who: user.name, what });
    }
    return find(context, id);
  }

  if (is("POST", "worklist", "invoice") && id) {
    if (!user.money) throw new Refused(403, "Your role can't create invoices.");
    const item = await find(context, id);
    if (item.rule !== "unbilled") throw new Refused(409, "Only finished jobs can be invoiced from here.");
    const job = (await store.job(item.left.id))!;
    try {
      const draft = await tools.invoicing.createDraft({ customerId: job.customerId, jobId: job.id, amount: job.value, requestId: item.key });
      await store.setState(item.key, {}, { at: now(), who: user.name, what: `created draft ${draft.id}` });
      await syncTool(store, tools, "invoicing", { backoff: context.backoff });
      return { invoice: draft.id };
    } catch (e) {
      if (e instanceof ToolOffline) throw new Refused(503, "Invoicing isn't answering, so no draft was created. Try again once it's back.");
      throw e;
    }
  }

  if (is("GET", "performance") && !id) {
    const result = await store.performance(today);
    if (!user.money) {
      result.waiting.amount = 0;
      for (const week of result.weeks) week.invoiced = week.waiting = 0;
    }
    return { ...result, money: user.money, lastGood: await store.lastGood(), offline: await store.failing() };
  }

  if (is("GET", "records") && !id) {
    const set = z.union([
      z.object({ of: z.enum(["waiting", "daysToInvoice", "repeats"]) }),
      z.object({ of: z.literal("week"), start: z.iso.date() }),
    ]).parse(query) as TraceSet;
    const rows = await store.trace(set, today);
    return { rows: user.money ? rows : rows.map((row): Trace => ({ ...row, value: null })) };
  }

  if (is("GET", "connections") && !id) return { runs: await store.runs(40), lastGood: await store.lastGood(), down: [...tools.offline] };

  if (is("POST", "connections", "sync") && id) return syncTool(store, tools, sourceParam.parse(id), { backoff: context.backoff });

  // Only the demo has this. It makes a sample tool misbehave.
  if (is("POST", "connections", "demo") && id) {
    const source = sourceParam.parse(id);
    const { what } = demo.parse(body);
    if (what === "again") return save(store, source, tools.all(source), now());
    if (what === "late") return save(store, source, tools.older(source), now());
    if (what === "offline") tools.offline.add(source);
    else tools.offline.delete(source);
    return syncTool(store, tools, source, { backoff: context.backoff });
  }

  throw new Refused(404, "Nothing here.");
}
