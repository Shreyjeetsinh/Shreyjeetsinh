import { terms } from "./search";

export type Topic = { name: string; assignee: string; words: string };

/** Ticket routing. In production this table is editable by the support team. */
export const topics: Topic[] = [
  { name: "Billing and contract", assignee: "Billing desk", words: "invoice billing plan subscription refund cancel upgrade downgrade card price receipt contract charged discount" },
  { name: "Rent and payments", assignee: "Payments team", words: "rent payment payout stripe late fee overdue paid cash reminder owner report bank debit transaction accountant" },
  { name: "Leases", assignee: "Leasing support", words: "lease renew sign signature deposit tenancy amendment move-out agreement" },
  { name: "Maintenance", assignee: "Maintenance support", words: "maintenance repair contractor inspection boiler leak request emergency certificate broken" },
  { name: "Account and access", assignee: "Account support", words: "password login sign-in two-step 2fa invite teammate role permission access user locked" },
  { name: "Setup and import", assignee: "Onboarding team", words: "import spreadsheet csv property unit add portal zapier integration connect export api" },
];

const fallback: Topic = { name: "General", assignee: "Support inbox", words: "" };

const indexed = topics.map((t) => ({ topic: t, words: new Set(terms(t.words)) }));

export function classify(text: string): Topic {
  const found = terms(text);
  const best = indexed
    .map(({ topic, words }) => ({ topic, score: found.filter((w) => words.has(w)).length }))
    .sort((a, b) => b.score - a.score)[0];
  return best.score > 0 ? best.topic : fallback;
}

export const isUrgent = (text: string) => /\b(gas leak|smell(s|ing)? gas|flood(ed|ing)?|fire|no heating|locked out|urgent|emergency)\b/i.test(text);
