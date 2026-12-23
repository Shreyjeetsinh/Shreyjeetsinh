import { Chat } from "@/components/chat";
import { accountApi } from "@/lib/accounts";
import { currentUser } from "@/lib/session";

const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export default async function Dashboard() {
  const user = await currentUser();
  const api = accountApi(user);
  const properties = api.properties();
  const requests = api.requests();
  const leases = api.leases();
  const overdue = user.scopes.includes("payments") ? api.overdue() : undefined;
  const units = properties.reduce((a, p) => a + p.units, 0);

  return (
    <div className="flex flex-1 items-start">
      <main className="min-w-0 flex-1 px-4 py-7 pb-24 md:px-8 lg:pb-10">
        <div className="mx-auto max-w-4xl">
          <h1 className="text-3xl font-bold tracking-tight">{user.company}</h1>
          <p className="mt-1 text-slate">
            {units} units in {properties.map((p) => p.name).join(", ")}
          </p>

          <section className="mt-8">
            <h2 className="text-lg font-bold">Open maintenance</h2>
            <ul className="mt-2 divide-y divide-line border-y border-line bg-white">
              {requests.map((r) => (
                <li key={r.title} className="grid grid-cols-[1fr_auto] gap-x-4 px-4 py-3">
                  <span className="font-medium">{r.title}</span>
                  <span className={r.status === "New" ? "font-semibold text-door" : "text-slate"}>{r.status}</span>
                  <span className="text-sm text-slate">{r.unit}, {r.property}</span>
                  <span className="text-right text-sm text-slate">{shortDate(r.opened)}</span>
                </li>
              ))}
            </ul>
          </section>

          <div className="mt-8 grid gap-8 md:grid-cols-2">
            <section>
              <h2 className="text-lg font-bold">Leases ending soon</h2>
              <ul className="mt-2 divide-y divide-line border-y border-line bg-white">
                {leases.map((l) => (
                  <li key={l.tenant} className="flex justify-between gap-4 px-4 py-3">
                    <span><span className="font-medium">{l.tenant}</span><br /><span className="text-sm text-slate">{l.unit}, {l.property}</span></span>
                    <span className="whitespace-nowrap">{shortDate(l.ends)}</span>
                  </li>
                ))}
              </ul>
            </section>
            <section>
              <h2 className="text-lg font-bold">Rent overdue</h2>
              {overdue === undefined ? (
                <p className="mt-2 border-y border-line bg-white px-4 py-3 text-slate">Your role can’t see payments. Ask an Owner if you need access.</p>
              ) : overdue.length === 0 ? (
                <p className="mt-2 border-y border-line bg-white px-4 py-3 text-slate">Every tenant is up to date.</p>
              ) : (
                <ul className="mt-2 divide-y divide-line border-y border-line bg-white">
                  {overdue.map((o) => (
                    <li key={o.tenant} className="flex justify-between gap-4 px-4 py-3">
                      <span><span className="font-medium">{o.tenant}</span><br /><span className="text-sm text-slate">{o.property}</span></span>
                      <span className="text-right">${o.amount.toLocaleString("en-US")}<br /><span className="text-sm text-slate">{o.days} days late</span></span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      </main>
      <Chat key={user.id} user={user} />
    </div>
  );
}
