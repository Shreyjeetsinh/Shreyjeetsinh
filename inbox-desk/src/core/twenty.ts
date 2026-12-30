import type { Crm, Person } from "./ports.ts";

type Row = { id: string; name: { firstName: string; lastName: string }; emails: { primaryEmail: string } };
const person = (r: Row): Person => ({ id: r.id, name: `${r.name.firstName} ${r.name.lastName}`.trim(), email: r.emails.primaryEmail });

/** Filter values are quoted, so a comma or bracket in an email can't add a second filter. */
const quoted = (s: string) => `"${s.replace(/["\\]/g, "")}"`;

/** Twenty's REST API. `http` is swapped for a stand-in in the demo and tests. */
export function twenty(o: { url: string; key: string; http?: typeof fetch }): Crm {
  const http = o.http ?? fetch;
  const call = async (path: string, init: RequestInit = {}) => {
    const res = await http(`${o.url}/rest${path}`, { ...init, headers: { authorization: `Bearer ${o.key}`, "content-type": "application/json" }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`Twenty answered ${res.status}`);
    return (await res.json()) as { data: { people?: Row[]; createPerson?: Row } };
  };
  const find = async (filter: string) => (await call(`/people?${new URLSearchParams({ filter, limit: "5" })}`)).data.people ?? [];
  return {
    byEmail: async (email) => (await find(`emails.primaryEmail[eq]:${quoted(email.toLowerCase())}`)).map(person)[0],
    byName: async (first, last) => (await find(`name.firstName[eq]:${quoted(first)},name.lastName[eq]:${quoted(last)}`)).map(person),
    create: async (p) => {
      const body = {
        name: { firstName: p.firstName, lastName: p.lastName },
        emails: { primaryEmail: p.email.toLowerCase() },
        ...(p.phone && { phones: { primaryPhoneNumber: p.phone } }),
      };
      const row = (await call("/people", { method: "POST", body: JSON.stringify(body) })).data.createPerson;
      if (!row) throw new Error("Twenty didn't return the new person");
      return person(row);
    },
  };
}
