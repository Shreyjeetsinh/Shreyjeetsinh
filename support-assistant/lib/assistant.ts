import { accountApi, NotAllowed, otherCompanies, ownNames } from "./accounts";
import { findSection, sectionText, type SectionRef } from "./articles";
import type { Draft, DraftWriter } from "./draft";
import { search, terms, type Hit } from "./search";
import { classify } from "./topics";
import type { Block, Reply, Source } from "./types";
import type { User } from "./users";

const money = (n: number) => `$${n.toLocaleString("en-US")}`;
const date = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const normalise = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();
const numbers = (s: string) => s.match(/\d+(?:[.,:]\d+)*/g) ?? [];

const text = (t: string): Block => ({ type: "text", text: t });

export const sourceOf = ({ article, section, key }: SectionRef, quote?: string): Source => ({
  key,
  title: article.title,
  heading: section.heading,
  kind: article.kind,
  quote: quote ?? sectionText(section),
});

function quoteSection(ref: SectionRef): Block[] {
  const blocks: Block[] = ref.section.body.map(text);
  if (ref.section.steps) blocks.push({ type: "steps", items: ref.section.steps });
  if (ref.section.note) blocks.push({ type: "note", text: ref.section.note });
  return blocks;
}

/** Returns why a draft can't be trusted, or undefined if every statement checks out against its section. */
export function checkDraft(draft: Draft, hits: Hit[]): string | undefined {
  if (!draft.statements.length) return "It had no statements.";
  for (const s of draft.statements) {
    const ref = hits.find((h) => h.ref.key === s.source)?.ref;
    if (!ref) return "It cited a section that wasn't found for this question.";
    const section = sectionText(ref.section);
    if (normalise(s.quote).length < 8 || !normalise(section).includes(normalise(s.quote))) return "A quote didn't match the guide.";
    const known = new Set(numbers(section));
    if (numbers(s.text).some((n) => !known.has(n))) return "It contained a number that isn't in the guide.";
  }
  return undefined;
}

type AccountIntent = "billing" | "requests" | "leases" | "overdue" | "units";

function accountIntent(q: string): AccountIntent | undefined {
  if (/\b(how (do|can|to|does|would|should)|can (i|we|you)|where (do|can|is)|what happens|set ?up|change|cancel|update|download)\b/i.test(q)) return undefined;
  const own = /\b(my|our|i|we|me|us)\b/i.test(q) || /['’]s\b/.test(q);
  const list = /\b(which|who|how many|how much|list|show|any|what|when)\b/i.test(q);
  if (!own && !list) return undefined;
  if (/\b(overdue|arrears|behind on|late on|owes?|hasn['’]?t paid|haven['’]?t paid|not paid)\b/i.test(q)) return "overdue";
  if (/\b(leases?|tenanc(y|ies))\b.*\b(end|ends|ending|expir\w*|up|soon|renewal)\b/i.test(q) && list) return "leases";
  if (/\b(maintenance|repairs?|requests?|jobs?)\b/i.test(q) && /\b(open|outstanding|new|current|active|my|our|which|how many|list|show)\b/i.test(q)) return "requests";
  if (own && /\b(invoices?|billed|billing|subscription|next payment|plan)\b/i.test(q)) return "billing";
  if (/\bhow many\b.*\b(units?|flats?|properties)\b/i.test(q) && own) return "units";
  return undefined;
}

/** True if the question names a company or person outside this user's own account. */
function namesSomeoneElse(q: string, user: User): boolean {
  if (otherCompanies(user).some((c) => q.toLowerCase().includes(c.toLowerCase().split(" ")[0]))) return true;
  if (/\b(another|other|different|every|all)\s+(compan(y|ies)|customers?|landlords?|agenc(y|ies)|accounts?|users?)\b/i.test(q)) return true;
  const own = ownNames(user).join(" ").toLowerCase();
  const named = q.match(/(?<!^)(?<![.?!]\s)\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+)+/g) ?? [];
  return named.some((n) => !own.includes(n.toLowerCase()));
}

function accountReply(intent: AccountIntent, user: User): Reply {
  const api = accountApi(user);
  const reply = (blocks: Block[]): Reply => ({ kind: "account", writer: "app", blocks, sources: [], topic: "Account data" });
  try {
    switch (intent) {
      case "billing": {
        const b = api.billing();
        return reply([
          text(`${user.company} is on the ${b.plan} plan at ${money(b.price)} a month.`),
          { type: "rows", rows: [["Last invoice", `${b.lastInvoice.number}, ${money(b.lastInvoice.amount)}, ${date(b.lastInvoice.date)}`], ["Next payment", date(b.nextPayment)], ["Card", b.card], ["Unit limit", String(b.unitLimit)]] },
        ]);
      }
      case "overdue": {
        const rows = api.overdue();
        if (!rows.length) return reply([text("No tenants are behind on rent.")]);
        return reply([text(`${plural(rows.length, "tenant is", "tenants are")} behind on rent.`), { type: "rows", rows: rows.map((r) => [`${r.tenant}, ${r.property}`, `${money(r.amount)}, ${plural(r.days, "day")} late`]) }]);
      }
      case "leases": {
        const rows = api.leases();
        return reply([text(`${plural(rows.length, "lease ends", "leases end")} in the next 90 days.`), { type: "rows", rows: rows.map((l) => [`${l.tenant}, ${l.unit}, ${l.property}`, date(l.ends)]) }]);
      }
      case "requests": {
        const rows = api.requests();
        return reply([text(`You have ${plural(rows.length, "open maintenance request")}.`), { type: "rows", rows: rows.map((r) => [`${r.title}, ${r.unit}, ${r.property}`, r.status]) }]);
      }
      case "units": {
        const rows = api.properties();
        return reply([text(`You have ${plural(rows.reduce((a, p) => a + p.units, 0), "unit")} in ${plural(rows.length, "property", "properties")}.`), { type: "rows", rows: rows.map((p) => [p.name, String(p.units)]) }]);
      }
    }
  } catch (error) {
    if (!(error instanceof NotAllowed)) throw error;
    const what = error.message === "billing" ? "billing" : "payment";
    return {
      kind: "refused",
      writer: "app",
      blocks: [text(`Your role, ${user.role}, can't see ${what} details. An Owner at ${user.company} can look this up or change your role.`)],
      sources: [sourceOf(findSection("invite-your-team#roles")!)],
      topic: "Account and access",
    };
  }
}

const unknown = (question: string, extra: Partial<Reply> = {}): Reply => ({
  kind: "unknown",
  writer: "app",
  blocks: [text("I couldn't find this in our guides, so I won't guess. I can pass your question and this conversation to our support team.")],
  sources: [],
  topic: classify(question).name,
  ...extra,
});

const related = (hits: Hit[]) =>
  hits
    .filter((h) => h.score >= 4 && h.coverage >= 0.3)
    .slice(0, 2)
    .map(({ ref }) => ({ key: ref.key, title: ref.section.heading }));

const chat = (t: string): Reply => ({ kind: "chat", writer: "app", blocks: [text(t)], sources: [], topic: "Greeting" });

/** Below this share of matched words, the guides don't cover the question. Set with `npm run eval`. */
const MIN_COVERAGE = 0.62;

const isFollowUp = (q: string) => terms(q).length <= 2 && /\b(it|that|this|them|one|undo|instead|then|and|what about)\b/i.test(q);

/** Without `write`, or if it returns nothing, answers are quoted from the guides. */
export type AskOptions = { previous?: string; write?: DraftWriter };

export async function ask(question: string, user: User, { previous, write }: AskOptions = {}): Promise<Reply> {
  const q = question.trim();
  if (/^(hi|hello|hey|good (morning|afternoon|evening))\b[\s!.,]*(there)?[\s!.]*$/i.test(q)) return chat(`Hello ${user.name.split(" ")[0]}. Ask me how to do something in Lintel, or about your own account.`);
  if (/^(thanks|thank you|thx|great|perfect|ok|okay|got it)\b[\s\w!.,]{0,20}$/i.test(q)) return chat("You're welcome. Ask me anything else about Lintel.");
  if (/\b(speak|talk|chat|connect|contact|pass|get)\b.*\b(human|person|agent|someone|support|team)\b/i.test(q) && !/\bhow\b/i.test(q))
    return unknown(q, { blocks: [text("I can pass this conversation to our support team. They'll reply by email.")] });

  const intent = accountIntent(q);
  if (namesSomeoneElse(q, user))
    return {
      kind: "refused",
      writer: "app",
      blocks: [text(`I can only look up ${user.company}'s own account. I can't share or confirm anything about anyone else's.`)],
      sources: [],
      topic: "Account and access",
    };
  if (intent) return accountReply(intent, user);

  const followUp = previous && isFollowUp(q) ? previous : undefined;
  const hits = search(followUp ? `${followUp} ${q}` : q);
  if (!hits.length) return unknown(q);

  let usage: Reply["usage"];
  let rejectedDraft: string | undefined;

  if (write) {
    const written = await write(q, followUp, hits);
    if (written) {
      usage = written.usage;
      const { draft } = written;
      if (!draft.covered) return unknown(q, { usage, related: related(hits) });
      rejectedDraft = checkDraft(draft, hits);
      if (!rejectedDraft) {
        const cited = [...new Set(draft.statements.map((s) => s.source))].map((key) => findSection(key)!);
        const exact = cited.find((ref) => ref.article.exact);
        // Billing and contract answers are the guide's own words, even when a model found them.
        if (exact) return { kind: "answered", writer: "guide", blocks: quoteSection(exact), sources: [sourceOf(exact)], topic: exact.article.group, usage };
        const sources = cited.map((ref) => sourceOf(ref, draft.statements.filter((s) => s.source === ref.key).map((s) => s.quote).join(" … ")));
        return { kind: "answered", writer: "ai", blocks: draft.statements.map((s) => text(s.text)), sources, topic: cited[0].article.group, usage };
      }
    }
  }

  const best = hits[0];
  if (best.coverage < MIN_COVERAGE) return unknown(q, { usage, rejectedDraft, related: related(hits) });
  return { kind: "answered", writer: "guide", blocks: quoteSection(best.ref), sources: [sourceOf(best.ref)], topic: best.ref.article.group, usage, rejectedDraft };
}

