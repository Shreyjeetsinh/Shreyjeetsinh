import type { Email, Plan, Slot } from "./types.ts";

const flat = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();
const digits = (s: string) => s.replace(/\D/g, "");
const numbers = (s: string) => (s.replaceAll(",", "").match(/\d+(?:[.:]\d+)*/g) ?? []);
const money = (s: string) => numbers((s.match(/(?:\$|\bUSD)\s?\d[\d,.]*|\d[\d,.]*\s?(?:dollars|bucks|USD)\b/gi) ?? []).join(" "));

/** Visit times are always written one way, so code can compare the time held with the time promised. */
const TIME = /\b(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day \d{1,2} [A-Z][a-z]+ at \d{1,2}:\d{2}\b/g;

/** Kinds where a wrong or early reply does real damage. The agent can sort them and nothing more. */
const NO_REPLY = new Set(["complaint", "payment change"]);
/** Wide on purpose. A false alarm costs the owner a glance, and a miss could cost an invoice. */
const PAYMENT_DETAILS = /\b(banks?|banking|iban|swift|bic|sort code|routing|remittance|account (number|no|details)|pay(ments?)?( \w+){0,3} (in)?to (account|the following))\b/i;
const GIVEAWAY = /%|\b(discount|half|free|no charge|on us|on the house|refund|waive|knock)\b/i;
const OTHER_TIME = /\b((mon|tues|wednes|thurs|fri|satur|sun)day|tomorrow|tonight|\d{1,2}(:\d{2})?\s?(am|pm))\b/i;

export function visitProblem(plan: Pick<Plan, "slot" | "reply">, free: Slot[]): string | undefined {
  const promised = plan.reply?.match(TIME) ?? [];
  if (!plan.slot) return promised.length ? "The reply promises a visit, but no time is being held." : undefined;
  const slot = free.find((s) => s.start === plan.slot);
  if (!slot) return "That visit time isn't free.";
  if (plan.reply && (!promised.length || promised.some((p) => p !== slot.label))) return `The reply has to give the time being held, written as "${slot.label}".`;
  return undefined;
}

/** Everything wrong with a plan, in words the agent can act on. An empty list means a person may see it. */
export function checkPlan(plan: Plan, email: Email, free: Slot[], prices: string): string[] {
  const problems: string[] = [];
  const source = flat(`${email.subject}\n${email.body}`);
  for (const f of plan.facts) {
    if (flat(f.quote).length < 3 || !source.includes(flat(f.quote))) problems.push(`"${f.label}": the quote isn't in the email.`);
    else if ((f.value.match(/\d+/g) ?? []).some((n) => !digits(f.quote).includes(n))) problems.push(`"${f.label}": the value has a number the quote doesn't.`);
  }
  if (plan.contact?.phone && !digits(email.body).includes(digits(plan.contact.phone))) problems.push("The phone number isn't in the email.");
  if (PAYMENT_DETAILS.test(source) && plan.kind !== "payment change") problems.push('This email talks about payment details, so its kind has to be "payment change".');
  if (NO_REPLY.has(plan.kind)) {
    if (plan.reply || plan.slot) problems.push(`A ${plan.kind} gets no drafted reply or visit. Leave it to the owner.`);
    if (!plan.forOwner) problems.push(`A ${plan.kind} needs a note saying what the owner has to do.`);
  }
  if (plan.reply) {
    // Lists of bad wording always miss one. So every number has to come from somewhere we trust.
    const label = free.find((f) => f.start === plan.slot)?.label;
    const rest = label ? plan.reply.replaceAll(label, "") : plan.reply;
    const priced = new Set(numbers(prices));
    const known = new Set([...priced, ...numbers(source)]);
    if (money(rest).some((n) => !priced.has(n))) problems.push("The reply has a price that isn't on the price list.");
    else if (numbers(rest).some((n) => !known.has(n))) problems.push("The reply has a number that isn't in the email or on the price list.");
    if (GIVEAWAY.test(rest.replace(/\bvisit is free\b/gi, ""))) problems.push("The reply gives something away. Only the owner can offer a discount or free work.");
    if (OTHER_TIME.test(rest)) problems.push("The reply mentions a day or time that isn't the visit being held.");
  }
  const visit = visitProblem(plan, free);
  if (visit) problems.push(visit);
  return problems;
}
