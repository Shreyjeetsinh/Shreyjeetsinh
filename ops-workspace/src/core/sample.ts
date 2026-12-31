import { addDays } from "./dates.ts";
import { ToolOffline, type InvoicingTool, type Tool, type Tools } from "./tools.ts";
import type { Source, User } from "./types.ts";

/** Corrie Lifts, its people, its customers and its numbers are made up. */
export const users: User[] = [
  { id: "marta", name: "Marta Olsen", role: "Operations manager", money: true },
  { id: "jonas", name: "Jonas Weber", role: "Finance", money: true },
  { id: "priya", name: "Priya Nair", role: "Field lead", money: false },
];

const names = [
  "Hotel Aurelia", "Northquay Offices", "St Brannock Hospital", "Linden Court Flats", "Marren & Sons Warehouse", "Opal Shopping Centre", "Tidewater Clinic", "Castell Museum",
  "Elm Street Car Park", "Vesper Student Halls", "Harrow Point Tower", "Grand Meridian Hotel", "Pellworth Library", "Kestrel Business Park", "Old Mill Apartments", "Sorrel House",
  "Foundry Lofts", "Beacon Primary School", "Riverside Theatre", "Alderney Care Home", "Union Station Plaza", "Copperfield Suites", "Halden Research Labs", "Juniper Court",
];
const engineers = ["T. Reyes", "A. Novak", "S. Lindqvist", "M. Adeyemi", "C. Duarte"];

type Raw = Record<string, any>;

/** The same numbers every time, laid out relative to today so the demo never goes stale. */
function build(today: string) {
  let seed = 41;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const between = (a: number, b: number) => a + Math.floor(random() * (b - a + 1));
  const at = (offset: number, hour = 9) => `${addDays(today, offset)}T${String(hour).padStart(2, "0")}:15:00.000Z`;
  const id = (i: number) => `C-${101 + i}`;

  const crm: Raw[] = names.map((name, i) => ({
    company_id: id(i), company_name: name,
    renewal: { on: addDays(today, i === 2 ? 19 : i === 11 ? 33 : 60 + between(0, 280)), amount_cents: between(24, 190) * 10_000 }, modified: Date.parse(at(-between(5, 60))),
  }));

  const jobs: Raw[] = [];
  const invoicing: Raw[] = [];
  const support: Raw[] = [];
  let jobNo = 4210, invoiceNo = 8830, ticketNo = 1560;

  const job = (customer: number, type: "PM" | "BD" | "RP", offset: number, extra: Raw = {}) => {
    const price = type === "PM" ? between(18, 42) * 10 : type === "BD" ? between(26, 78) * 10 : between(90, 420) * 10;
    const done = offset <= 0;
    const row: Raw = {
      ref: `J-${jobNo++}`, account: id(customer), type, state: done ? "DONE" : "PLANNED", visit_day: addDays(today, offset),
      ...(done && { done_day: addDays(today, offset) }), tech: engineers[between(0, 4)], price, last_edit: at(Math.min(offset, 0), 16), ...extra,
    };
    jobs.push(row);
    return row;
  };
  const invoice = (row: Raw, offset: number, status: "draft" | "sent" | "paid", dueIn = 30) =>
    invoicing.push({
      number: `INV-${invoiceNo++}`, customer: row.account, job_reference: row.ref, status, issued: addDays(today, offset), due: addDays(today, offset + dueIn),
      total: Math.round(row.price * 100), updated_at: at(Math.min(offset + (status === "paid" ? between(4, 20) : 0), 0), 11),
    });
  const ticket = (customer: number, title: string, urgent: boolean, offset: number, promised: number | null, closed = false) => {
    const row = { id: `T-${ticketNo++}`, org: id(customer), title, urgent, closed, created: addDays(today, offset), promised_visit: promised === null ? null : addDays(today, promised), updated: at(offset, 10) };
    support.push(row);
    return row;
  };

  // The ordinary flow: twelve weeks of work, billed a little faster each month.
  for (let offset = -88; offset <= -5; offset++) {
    if ([0, 6].includes(new Date(addDays(today, offset)).getUTCDay())) continue;
    for (let n = between(1, 3); n > 0; n--) {
      const customer = between(0, 23);
      const type = random() < 0.62 ? "PM" : random() < 0.4 ? "BD" : "RP";
      const quiet = [2, 6, 11].includes(customer) && type === "BD";
      const row = job(quiet ? customer + 1 : customer, type, offset);
      const billed = Math.min(offset + (offset < -45 ? between(4, 9) : between(2, 5)), 0);
      invoice(row, billed, billed > -24 ? "sent" : "paid");
    }
  }
  // Finished, and nobody raised the invoice.
  for (const [customer, type, offset, price] of [[5, "RP", -26, 3840], [14, "RP", -17, 2160], [9, "BD", -12, 640], [20, "RP", -9, 1975], [7, "PM", -6, 380], [17, "BD", -4, 520]] as const) job(customer, type, offset, { price });
  // Still fresh, so not a problem yet.
  job(3, "PM", -1);
  job(12, "PM", 0);
  // Contracts about to renew after a bad run.
  for (const offset of [-41, -27, -13, -6]) invoice(job(2, "BD", offset), Math.min(offset + 3, 0), offset < -24 ? "paid" : "sent");
  for (const offset of [-38, -20, -8]) invoice(job(11, "BD", offset), offset + 3, "sent");
  // Overdue, while the customer waits on us.
  invoice(job(6, "RP", -52, { price: 2890 }), -48, "sent");
  ticket(6, "Lift 2 stops between floors", true, -5, null);
  invoice(job(16, "RP", -44, { price: 1450 }), -41, "sent");
  ticket(16, "Doors reopen on ground floor", true, -2, null);
  // A visit was promised, and no job was ever booked.
  ticket(18, "Stage lift noisy on descent", false, -9, -3);
  ticket(22, "Goods lift sensor fault", true, -4, 1);
  // Promised and booked, as it should be.
  job(13, "BD", 2, { desk_ref: ticket(13, "Alarm button not lit", false, -3, 2).id });
  job(4, "PM", 3);
  for (const [customer, title] of [[1, "Call panel cracked"], [8, "Light out in lift 1"], [10, "Certificate copy needed"]] as const) ticket(customer, title, false, -between(12, 40), null, true);
  // One record that can't be used. It's set aside and the rest of the batch still goes in.
  invoicing.push({ number: `INV-${invoiceNo++}`, customer: "", job_reference: null, status: "draft", issued: addDays(today, -1), due: addDays(today, 29), total: 12_000, updated_at: at(-1) });

  return { crm, jobs, invoicing, support };
}

export type SampleTools = Tools & { offline: Set<Source>; older(source: Source): unknown[]; all(source: Source): unknown[] };

export function sampleTools(today: string): SampleTools {
  const data = build(today);
  const offline = new Set<Source>();
  const drafts = new Map<string, string>();
  const reach = (source: Source) => {
    if (offline.has(source)) throw new ToolOffline("The tool did not answer");
  };
  const tool = (source: Source): Tool => ({
    async page(cursor) {
      reach(source);
      const end = cursor + 50;
      return { records: data[source].slice(cursor, end), next: end < data[source].length ? end : null };
    },
  });
  const invoicing: InvoicingTool = {
    ...tool("invoicing"),
    async createDraft({ customerId, jobId, amount, requestId }) {
      reach("invoicing");
      const existing = drafts.get(requestId);
      if (existing) return { id: existing };
      const id = `INV-${9400 + drafts.size}`;
      drafts.set(requestId, id);
      data.invoicing.push({ number: id, customer: customerId, job_reference: jobId, status: "draft", issued: today, due: addDays(today, 30), total: amount, updated_at: new Date().toISOString() });
      return { id };
    },
  };
  return {
    crm: tool("crm"), jobs: tool("jobs"), support: tool("support"), invoicing, offline,
    all: (source) => data[source],
    /** The first record as it looked before its last edit, the way a delayed webhook would deliver it. */
    older(source) {
      const row = structuredClone(data[source][0]!);
      const before = Date.parse("2020-01-01");
      for (const field of ["last_edit", "updated_at", "updated"]) if (field in row) row[field] = new Date(before).toISOString();
      if ("modified" in row) row.modified = before;
      return [row];
    },
  };
}
