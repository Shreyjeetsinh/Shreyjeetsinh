import type { Calendar, Mail } from "./ports.ts";
import { EMAILS, PEOPLE, SLOTS } from "./sample.ts";
import { slotLabel } from "./slots.ts";

/** "offline": the call never arrives. "lost": the work is done, but the answer never comes back. */
export type Fault = "none" | "offline" | "lost";
export type System = "twenty" | "linear" | "calendar" | "mail";

type PersonRow = { id: string; name: { firstName: string; lastName: string }; emails: { primaryEmail: string }; phones?: { primaryPhoneNumber: string }; fresh?: boolean };
export type World = {
  people: PersonRow[];
  issues: { id: string; identifier: string; title: string; description: string }[];
  events: { id: string; start: string; title: string }[];
  sent: { messageId: string; to: string; subject: string; body: string }[];
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** Stand-ins for Twenty, Linear, the calendar and the mailbox. The first two are spoken to over their own APIs. */
export function pretend() {
  const world: World = { people: structuredClone(PEOPLE), issues: [], events: [], sent: [] };
  const faults: Partial<Record<System, Fault>> = {};

  /** A fault hits one write, then clears, so pressing "Try again" shows the recovery. */
  async function through<T>(system: System, label: string, work: () => T): Promise<T> {
    const fault = faults[system] ?? "none";
    delete faults[system];
    if (fault === "offline") throw new Error(`${label} can't be reached`);
    const result = work();
    if (fault === "lost") throw new Error(`${label} stopped answering, so it isn't known whether this was saved`);
    return result;
  }

  const http = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    if (url.host === "api.linear.app") {
      const { query, variables: v } = body;
      if (query.startsWith("query")) return json({ data: { issues: { nodes: world.issues.filter((i) => i.id === v.id) } } });
      return through("linear", "Linear", () => {
        if (world.issues.some((i) => i.id === v.input.id)) return json({ errors: [{ message: "Entity already exists" }] });
        const issue = { id: v.input.id, identifier: `FER-${41 + world.issues.length}`, title: v.input.title, description: v.input.description };
        world.issues.push(issue);
        return json({ data: { issueCreate: { success: true, issue } } });
      });
    }
    if (init.method === "POST")
      return through("twenty", "Twenty", () => {
        if (world.people.some((p) => p.emails.primaryEmail === body.emails.primaryEmail)) return json({ messages: ["A duplicate entry was detected"] }, 400);
        const createPerson: PersonRow = { id: crypto.randomUUID(), ...body, fresh: true };
        world.people.push(createPerson);
        return json({ data: { createPerson } }, 201);
      });
    const tests = [...url.searchParams.get("filter")!.matchAll(/([\w.]+)\[eq\]:"([^"]*)"/g)];
    const read = (p: PersonRow, path: string) => path.split(".").reduce<any>((o, k) => o?.[k], p);
    return json({ data: { people: world.people.filter((p) => tests.every(([, path, value]) => read(p, path!) === value)) } });
  }) as typeof fetch;

  const calendar: Calendar = {
    free: async () => SLOTS.filter((s) => !world.events.some((e) => e.start === s)).map((start) => ({ start, label: slotLabel(start) })),
    find: async (id) => world.events.filter((e) => e.id === id).map((e) => slotLabel(e.start))[0],
    hold: (e) => through("calendar", "The calendar", () => (world.events.push(e), slotLabel(e.start))),
  };
  const mail: Mail = {
    inbox: async () => EMAILS,
    findSent: async (id) => world.sent.find((m) => m.messageId === id)?.to,
    send: (m) => through("mail", "The mail server", () => (world.sent.push(m), m.to)),
  };
  return { world, faults, http, calendar, mail };
}
export type Pretend = ReturnType<typeof pretend>;
