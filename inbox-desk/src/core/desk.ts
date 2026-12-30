import { checkPlan, visitProblem } from "./check.ts";
import type { Ports } from "./ports.ts";
import type { Item, Plan, Step, StepName } from "./types.ts";

export class Refused extends Error {}

/**
 * Holds the agent's plans until a person approves them, then carries them out.
 * The agent can reach `submit`. Only the owner's screen can reach `approve`.
 */
export function desk({ crm, tasks, calendar, mail, store }: Ports, prices: string) {
  const emailOf = async (id: string) => {
    const email = (await mail.inbox()).find((e) => e.id === id);
    if (!email) throw new Refused("There's no email with that id.");
    return email;
  };

  async function submit(plan: Plan): Promise<{ accepted: boolean; problems: string[] }> {
    const email = await emailOf(plan.emailId);
    const before = store.get(plan.emailId);
    if (before && before.status !== "waiting") throw new Refused(`The owner has already dealt with this one. It is ${before.status}.`);
    const problems = checkPlan(plan, email, await calendar.free(), prices);
    if (problems.length) return { accepted: false, problems };

    const warnings: string[] = [];
    if (plan.contact && !(await crm.byEmail(email.from.email))) {
      const twins = await crm.byName(plan.contact.firstName, plan.contact.lastName);
      if (twins[0]) warnings.push(`Twenty already has a ${twins[0].name}, under ${twins[0].email}. Approving adds a second record.`);
    }
    const names: StepName[] = [];
    if (plan.contact) names.push("contact");
    if (plan.slot) names.push("visit");
    if (plan.task) names.push("task");
    if (plan.reply) names.push("reply"); // Last, so nobody is promised anything that wasn't recorded.
    store.put({ emailId: plan.emailId, plan, status: "waiting", warnings, steps: names.map((name) => ({ name, key: crypto.randomUUID(), tried: false, done: false })) });
    return { accepted: true, problems: [] };
  }

  async function run(step: Step, plan: Plan, again: boolean): Promise<{ ref: string; note?: string }> {
    const email = await emailOf(plan.emailId);
    const found = (ref: string) => ({ ref, note: "Already there from the last try, so it wasn't made twice" });
    if (step.name === "contact") {
      const known = await crm.byEmail(email.from.email);
      if (known) return again ? found(known.name) : { ref: known.name, note: "Already in Twenty" };
      return { ref: (await crm.create({ ...plan.contact!, email: email.from.email })).name };
    }
    if (step.name === "task") {
      const known = again && (await tasks.find(step.key));
      return known ? found(known) : { ref: await tasks.create({ id: step.key, ...plan.task! }) };
    }
    if (step.name === "visit") {
      const known = again && (await calendar.find(step.key));
      return known ? found(known) : { ref: await calendar.hold({ id: step.key, start: plan.slot!, title: `Site visit: ${email.from.name}` }) };
    }
    const messageId = `<${step.key}@inbox-desk>`;
    const known = again && (await mail.findSent(messageId));
    return known ? found(known) : { ref: await mail.send({ messageId, to: email.from.email, subject: `Re: ${email.subject}`, body: plan.reply! }) };
  }

  /** The owner may change the reply and the visit time before anything has run. */
  async function approve(emailId: string, edits: { reply?: string; slot?: string } = {}): Promise<Item> {
    const start = store.get(emailId);
    if (!start) throw new Refused("There's no plan for that email.");
    const fresh = start.status === "waiting";
    if (!store.claim(emailId, ["waiting", "stopped"])) throw new Refused(`This one is already ${start.status}.`);
    const item: Item = structuredClone({ ...start, status: "running", error: undefined });
    const stop = (error: string | undefined, status: Item["status"]) => {
      store.put({ ...item, status, error });
      return store.get(emailId)!;
    };
    try {
      if (fresh) {
        if (item.plan.reply && edits.reply?.trim()) item.plan.reply = edits.reply.trim();
        if (item.plan.slot && edits.slot) item.plan.slot = edits.slot;
        const problem = visitProblem(item.plan, await calendar.free());
        if (problem) return stop(problem, "waiting");
      }
      store.put(item);
      for (const step of item.steps) {
        if (step.done) continue;
        const again = step.tried;
        step.tried = true;
        store.put(item); // Saved before the call, so a crash in the middle still counts as a try.
        Object.assign(step, await run(step, item.plan, again), { done: true });
        store.put(item);
      }
      return stop(undefined, "done");
    } catch (e) {
      return stop(e instanceof Error ? e.message : String(e), item.steps.some((s) => s.tried) ? "stopped" : "waiting");
    }
  }

  function reject(emailId: string): Item {
    const item = store.get(emailId);
    if (!item || !store.claim(emailId, ["waiting"])) throw new Refused("Only a waiting plan can be turned down.");
    store.put({ ...item, status: "rejected" });
    return store.get(emailId)!;
  }

  return { submit, approve, reject, items: () => store.all(), inbox: () => mail.inbox(), free: () => calendar.free(), find: (email: string) => crm.byEmail(email) };
}
export type Desk = ReturnType<typeof desk>;

export function memoryStore(): Ports["store"] {
  const rows = new Map<string, Item>();
  return {
    get: (id) => structuredClone(rows.get(id)),
    all: () => [...rows.values()].map((r) => structuredClone(r)),
    put: (item) => void rows.set(item.emailId, structuredClone(item)),
    claim: (id, from) => {
      const row = rows.get(id);
      if (!row || !from.includes(row.status)) return false;
      row.status = "running";
      return true;
    },
  };
}
