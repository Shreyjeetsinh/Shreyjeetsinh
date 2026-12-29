import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import pg from "pg";
import { migrate } from "../scripts/migrate.ts";
import { handle, type Call } from "../src/core/api.ts";
import { sampleTools, users, type SampleTools } from "../src/core/sample.ts";
import { save, syncTool } from "../src/core/sync.ts";
import { sources, type Item, type Performance, type Store, type SyncRun, type Trace } from "../src/core/types.ts";
import { createApp } from "../src/server/index.ts";
import { MemoryStore } from "../src/store/memory.ts";
import { PostgresStore } from "../src/store/postgres.ts";

const today = "2026-12-29";
const [marta, jonas, priya] = users as [typeof users[0], typeof users[0], typeof users[0]];
const admin = process.env.TEST_DATABASE_URL;
let pool: pg.Pool;
let made = 0;

before(async () => {
  if (!admin) return;
  await migrate(admin, "test-only");
  const url = new URL(admin);
  url.username = "ops_app";
  url.password = "test-only";
  pool = new pg.Pool({ connectionString: url.href });
});
after(() => pool?.end());

const stores: [string, () => Store][] = [["memory", () => new MemoryStore()]];
if (admin) stores.push(["PostgreSQL", () => new PostgresStore(pool, `test-${Date.now()}-${made++}`)]);
else console.warn("TEST_DATABASE_URL is not set, so the PostgreSQL tests are skipped.");

async function open(make: () => Store) {
  const store = make();
  const tools = sampleTools(today);
  for (const source of sources) await syncTool(store, tools, source, { backoff: 0 });
  const as = async <T>(user: typeof marta, method: string, path: string, body?: unknown, query?: Call["query"]) => {
    const reply = await handle({ method, path, body, query }, { store, tools, user, today, backoff: 0 });
    return { status: reply.status, body: reply.body as T };
  };
  const list = async (user = marta) => (await as<{ items: Item[] }>(user, "GET", "/worklist")).body.items;
  return { store, tools, as, list };
}

for (const [name, make] of stores) {
  describe(name, () => {
    test("reading everything twice adds nothing the second time", async () => {
      const { store, tools } = await open(make);
      for (const source of sources) {
        const run = await syncTool(store, tools, source);
        assert.deepEqual([run.added, run.changed, run.older], [0, 0, 0]);
        assert.ok(run.same > 0);
      }
    });

    test("an old version arriving late never overwrites a newer one", async () => {
      const { store, tools } = await open(make);
      const first = await store.job("J-4210");
      const run = await save(store, "jobs", [{ ...(tools.older("jobs")[0] as object), price: 1 }], new Date().toISOString());
      assert.equal(run.older, 1);
      assert.deepEqual(await store.job("J-4210"), first);
    });

    test("one bad record is set aside and the rest are saved", async () => {
      const { store } = await open(make);
      const run = (await store.runs(10)).find((r) => r.source === "invoicing")!;
      assert.deepEqual(run.rejected.map((r) => r.why), ["no customer"]);
      assert.ok(run.added > 100);
    });

    test("a tool that stops answering is retried and leaves the last good data", async () => {
      const { store, tools, list } = await open(make);
      const items = await list();
      tools.offline.add("invoicing");
      const run = await syncTool(store, tools, "invoicing", { backoff: 0 });
      assert.deepEqual([run.ok, run.attempts], [false, 3]);
      assert.deepEqual(await store.failing(), ["invoicing"]);
      assert.deepEqual(await list(), items);
    });

    test("the worklist finds each kind of gap", async () => {
      const { list } = await open(make);
      const count = (rule: string, items: Item[]) => items.filter((i) => i.rule === rule).length;
      const items = await list();
      assert.deepEqual([count("unbilled", items), count("chasing", items), count("renewal", items), count("promised", items)], [6, 2, 2, 2]);
    });

    test("creating an invoice closes the gap, and asking twice makes one invoice", async () => {
      const { store, tools, as, list } = await open(make);
      const item = (await list()).find((i) => i.rule === "unbilled")!;
      const total = tools.all("invoicing").length;
      const made = await as<{ invoice: string }>(jonas, "POST", `/worklist/${encodeURIComponent(item.key)}/invoice`);
      assert.equal(made.status, 200);
      const again = await tools.invoicing.createDraft({ customerId: "x", jobId: item.left.id, amount: 1, requestId: item.key });
      assert.equal(again.id, made.body.invoice);
      assert.equal(tools.all("invoicing").length, total + 1);
      assert.ok(!(await store.gaps(today)).some((g) => g.key === item.key));
    });

    test("no invoice is claimed when invoicing is down", async () => {
      const { tools, as, list } = await open(make);
      tools.offline.add("invoicing");
      const item = (await list()).find((i) => i.rule === "unbilled")!;
      assert.equal((await as(jonas, "POST", `/worklist/${encodeURIComponent(item.key)}/invoice`)).status, 503);
      assert.deepEqual((await list()).find((i) => i.key === item.key)!.history, []);
    });

    test("a field lead gets no amounts and can't invoice", async () => {
      const { as, list } = await open(make);
      const items = await list(priya);
      assert.ok(items.length && items.every((i) => i.amount === null && i.rule !== "chasing"));
      assert.equal((await as(priya, "POST", `/worklist/${encodeURIComponent("unbilled:" + items.find((i) => i.rule === "unbilled")!.left.id)}/invoice`)).status, 403);
      const perf = (await as<Performance>(priya, "GET", "/performance")).body;
      assert.ok(perf.waiting.amount === 0 && perf.weeks.every((w) => w.invoiced === 0 && w.waiting === 0));
      const { rows } = (await as<{ rows: Trace[] }>(priya, "GET", "/records", undefined, { of: "waiting" })).body;
      assert.ok(rows.length && rows.every((r) => r.value === null));
    });

    test("owner, notes and history are kept", async () => {
      const { as, list } = await open(make);
      const path = `/worklist/${encodeURIComponent((await list(priya))[0]!.key)}`;
      await as(marta, "POST", path, { action: "assign", owner: "priya" });
      const { body } = await as<Item>(priya, "POST", path, { action: "done", note: "Called them" });
      assert.deepEqual([body.owner, body.done, body.history.map((h) => h.what)], ["priya", true, ["gave this to Priya Nair", "marked this handled: Called them"]]);
    });

    test("each figure equals the records behind it", async () => {
      const { as } = await open(make);
      const perf = (await as<Performance>(marta, "GET", "/performance")).body;
      const rows = async (query: Call["query"]) => (await as<{ rows: Trace[] }>(marta, "GET", "/records", undefined, query)).body.rows;
      const sum = (list: Trace[]) => list.reduce((a, r) => a + r.value!, 0);
      assert.equal(sum(await rows({ of: "waiting" })), perf.waiting.amount);
      assert.equal((await rows({ of: "repeats" })).length, perf.repeats.reduce((a, r) => a + r.breakdowns, 0));
      for (const week of perf.weeks) assert.equal(sum(await rows({ of: "week", start: week.start })), week.invoiced + week.waiting);
    });

    test("bad input is refused", async () => {
      const { as, list } = await open(make);
      const key = encodeURIComponent((await list())[0]!.key);
      assert.equal((await as(marta, "POST", `/worklist/${key}`, { action: "assign", owner: "nobody" })).status, 400);
      assert.equal((await as(marta, "GET", "/records", undefined, { of: "week", start: "1' or 1=1" })).status, 400);
      assert.equal((await as(marta, "POST", "/connections/payroll/sync")).status, 400);
      assert.equal((await as(marta, "GET", "/nothing")).status, 404);
    });
  });
}

describe("both stores", { skip: !admin }, () => {
  test("give identical answers", async () => {
    const [a, b] = await Promise.all(stores.map(([, make]) => open(make)));
    assert.deepEqual(await b!.store.gaps(today), await a!.store.gaps(today));
    assert.deepEqual(await b!.store.performance(today), await a!.store.performance(today));
    const strip = (rows: Trace[]) => rows.map(({ syncedAt: _, ...r }) => ({ ...r, invoice: r.invoice && { ...r.invoice, syncedAt: "" } }));
    for (const set of [{ of: "waiting" }, { of: "daysToInvoice" }, { of: "repeats" }, { of: "week", start: "2026-12-07" }] as const)
      assert.deepEqual(strip(await b!.store.trace(set, today)), strip(await a!.store.trace(set, today)));
  });
});

describe("PostgreSQL only", { skip: !admin }, () => {
  test("one workspace can't read or write another's rows", async () => {
    const { store } = await open(stores[1]![1]);
    const other = new PostgresStore(pool, "someone-else");
    assert.equal(await other.job("J-4210"), null);
    assert.deepEqual(await other.gaps(today), []);
    await assert.rejects(other.run((db) => db.query("insert into item_state (workspace_id, item_key) values ('test', 'x')")), /row-level security/);
    assert.ok(await store.job("J-4210"));
    assert.equal((await pool.query("select count(*) as n from jobs")).rows[0].n, 0);
  });

  test("the same batch arriving five times at once is saved once", async () => {
    const store = stores[1]![1]();
    const tools: SampleTools = sampleTools(today);
    const runs: SyncRun[] = await Promise.all(Array.from({ length: 5 }, () => syncTool(store, tools, "jobs")));
    assert.ok(runs.every((r) => r.ok));
    const total = await (store as PostgresStore).run(async (db) => (await db.query("select count(*) as n from jobs")).rows[0].n);
    assert.equal(total, tools.all("jobs").length);
  });

  test("the HTTP server needs a signed session", async () => {
    const { app, ready } = createApp(stores[1]![1](), "test-secret", 0);
    await ready();
    const server = app.listen(0);
    try {
      const base = `http://localhost:${(server.address() as { port: number }).port}/api`;
      assert.equal((await fetch(`${base}/worklist`)).status, 401);
      assert.equal((await fetch(`${base}/worklist`, { headers: { cookie: "session=marta.forged" } })).status, 401);
      const signIn = await fetch(`${base}/session`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ user: "marta" }) });
      const cookie = signIn.headers.get("set-cookie")!.split(";")[0]!;
      const { items } = (await (await fetch(`${base}/worklist`, { headers: { cookie } })).json()) as { items: Item[] };
      assert.equal(items.filter((i) => i.rule === "unbilled").length, 6);
    } finally {
      server.close();
    }
  });
});
