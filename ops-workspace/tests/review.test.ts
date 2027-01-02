import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import pg from "pg";
import { migrate } from "../scripts/migrate.ts";
import { handle } from "../src/core/api.ts";
import type { ReviewJob } from "../src/core/review-api.ts";
import { readNote, stateOf, type NoteReader, type Trick } from "../src/core/review.ts";
import { sampleTools, savedReader, users } from "../src/core/sample.ts";
import { save, syncTool } from "../src/core/sync.ts";
import { sources, type Job, type Store } from "../src/core/types.ts";
import { MemoryStore } from "../src/store/memory.ts";
import { PostgresStore } from "../src/store/postgres.ts";

/** Each test starts with the requirement it proves. The numbers match the functional requirements document. */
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
if (admin) stores.push(["PostgreSQL", () => new PostgresStore(pool, `review-${Date.now()}-${made++}`)]);

async function open(make: () => Store, reader: NoteReader = savedReader) {
  const store = make();
  const tools = sampleTools(today);
  for (const source of sources) await syncTool(store, tools, source, { backoff: 0 });
  const call = async <T>(user: typeof marta, method: string, path: string, body?: unknown) => {
    const reply = await handle({ method, path, body }, { store, tools, reader, user, today, backoff: 0 });
    return { status: reply.status, body: reply.body as T & { error?: string } };
  };
  const list = async (user = jonas) => (await call<{ jobs: ReviewJob[] }>(user, "GET", "/review")).body.jobs;
  const of = async (customer: string, user = jonas) => (await list(user)).find((j) => j.customer === customer)!;
  const act = (job: ReviewJob, body: object, user = jonas) => call<ReviewJob>(user, "POST", `/review/${job.jobId}`, { version: job.version, ...body });
  const drafts = () => tools.all("invoicing").filter((i) => (i as { number: string }).number.startsWith("INV-94"));
  return { store, tools, call, list, of, act, drafts };
}
const opal = "Opal Shopping Centre", mill = "Old Mill Apartments", vesper = "Vesper Student Halls", union = "Union Station Plaza", castell = "Castell Museum", beacon = "Beacon Primary School";

for (const [name, make] of stores) {
  describe(`invoice review, ${name}`, () => {
    test("FR-1 lists every finished job without an invoice, oldest first", async () => {
      const { list } = await open(make);
      assert.deepEqual((await list()).map((j) => [j.customer, j.days, j.blockers]), [[opal, 26, 0], [mill, 17, 0], [vesper, 12, 2], [union, 9, 1], [castell, 6, 0], [beacon, 4, 0]]);
    });

    test("FR-2 and FR-4 lines carry a quote, and prices come from the price list", async () => {
      const greedy: NoteReader = { read: async (note) => ((await savedReader.read(note)) as object[]).map((l) => ({ ...l, price: 1, amount: 1 })) };
      const { of } = await open(make, greedy);
      const job = await of(opal);
      assert.deepEqual(job.lines.map((l) => [l.code, l.quantity, l.price]), [["DOP", 1, 285_000], ["ROL", 2, 13_500], ["LAB", 8, 9_000]]);
      assert.equal(job.total, 384_000);
      assert.ok(job.lines.every((l) => job.note.includes(l.quote!)));
    });

    test("FR-2 the note finds work the field job price missed", async () => {
      const job = await (await open(make)).of(mill);
      assert.deepEqual([job.estimate, job.total], [216_000, 235_500]);
    });

    test("FR-3, FR-5 and FR-6 an invented part, a wrong number and a double charge are refused and block approval", async () => {
      for (const [trick, why] of [["invent", /doesn't say this/], ["quantity", /The note says 8, and the AI said 16/], ["twice", /already on this invoice/]] as [Trick, RegExp][]) {
        const { of, act, drafts } = await open(make);
        const { body } = await act(await of(opal), { action: "read", trick });
        assert.match(body.lines.find((l) => l.state === "refused")!.why!, why);
        assert.equal((await act(body, { action: "approve" })).status, 409);
        assert.equal(drafts().length, 0);
      }
    });

    test("FR-5 a range is never guessed, and the field lead can answer it", async () => {
      const { of, act } = await open(make);
      const job = await of(union, priya);
      const line = job.lines.find((l) => l.state === "quantity")!;
      assert.equal(line.why, "The note says both 4 and 5.");
      const { body } = await act(job, { action: "quantity", line: line.id, quantity: 4.5 }, priya);
      assert.equal(body.blockers, 0);
      assert.equal((await of(union)).total, 197_500);
    });

    test("FR-7 damage on a covered contract is a person's decision", async () => {
      const { of, act } = await open(make);
      let job = await of(vesper);
      const open2 = job.lines.filter((l) => l.state === "cover");
      assert.deepEqual(open2.map((l) => l.code), ["CALL", "LAB"]);
      for (const l of open2) job = (await act(job, { action: "cover", line: l.id, covered: true })).body;
      assert.deepEqual([job.blockers, job.total, job.estimate], [0, 30_000, 64_000]);
      job = (await act(job, { action: "cover", line: open2[0]!.id, covered: false })).body;
      assert.equal(job.total, 46_000);
    });

    test("FR-8 sentences that no line uses are shown", async () => {
      const job = await (await open(make)).of(beacon);
      assert.ok(job.unused.includes("Caretaker wants a price for a new handrail, please send a quote."));
      assert.equal(job.total, 52_000);
    });

    test("FR-9 finance can leave out and add lines, at list price, and never the same item twice", async () => {
      const { of, act } = await open(make);
      let job = await of(castell);
      assert.equal((await act(job, { action: "add", code: "SVC", quantity: 1 })).status, 409);
      job = (await act(job, { action: "add", code: "BTN", quantity: 2 })).body;
      assert.equal(job.total, 51_000);
      job = (await act(job, { action: "remove", line: job.lines.at(-1)!.id })).body;
      assert.equal(job.total, 38_000);
      job = (await act(job, { action: "remove", line: job.lines[0]!.id })).body;
      assert.match((await act(job, { action: "approve" })).body.error!, /nothing to charge/);
    });

    test("FR-10 approving creates a draft for the reviewed total and takes the job off the worklist", async () => {
      const { store, of, act, drafts } = await open(make);
      const { status, body } = await act(await of(mill), { action: "approve" });
      assert.deepEqual([status, body.status], [200, "invoiced"]);
      assert.deepEqual(drafts().map((d) => (d as { total: number }).total), [235_500]);
      assert.ok(!(await store.gaps(today)).some((g) => g.key === `unbilled:${body.jobId}`));
      assert.equal((await act(body, { action: "approve" })).status, 409);
    });

    test("FR-11 a lost reply locks the invoice, and trying again gives one draft", async () => {
      const { store, tools, of, act, drafts } = await open(make);
      assert.equal((await act(await of(mill), { action: "approve", silent: true })).status, 503);
      // The invoice may turn up in a normal read before anyone presses the button again.
      await syncTool(store, tools, "invoicing", { backoff: 0 });
      const locked = await of(mill);
      assert.equal(locked.status, "sending");
      assert.equal((await act(locked, { action: "remove", line: 1 })).status, 409);
      const again = await act(locked, { action: "approve" });
      assert.deepEqual([again.status, again.body.status, drafts().length], [200, "invoiced", 1]);
    });

    test("FR-11 when Invoicing is down nothing is claimed", async () => {
      const { tools, of, act, drafts } = await open(make);
      tools.offline.add("invoicing");
      assert.equal((await act(await of(castell), { action: "approve" })).status, 503);
      assert.equal(drafts().length, 0);
      tools.offline.clear();
      assert.equal((await act(await of(castell), { action: "approve" })).status, 200);
      assert.equal(drafts().length, 1);
    });

    test("FR-12 a field lead gets no amounts and can't decide, change or approve", async () => {
      const { call, list, of, act } = await open(make);
      assert.ok((await list(priya)).every((j) => j.total === null && j.estimate === null && j.lines.every((l) => l.price === null && l.amount === null)));
      const { prices } = (await call<{ prices: { price: number | null }[] }>(priya, "GET", "/review")).body;
      assert.ok(prices.every((p) => p.price === null));
      const job = await of(vesper, priya);
      for (const body of [{ action: "approve" }, { action: "cover", line: 1, covered: true }, { action: "remove", line: 1 }, { action: "add", code: "BTN", quantity: 1 }, { action: "read" }, { action: "quantity", line: 3, quantity: 9 }])
        assert.equal((await act(job, body, priya)).status, 403, JSON.stringify(body));
    });

    test("FR-13 a note changed after it was read has to be read again", async () => {
      const { store, tools, of, act } = await open(make);
      const job = await of(castell);
      const row = tools.all("jobs").find((r) => (r as { ref: string }).ref === job.jobId) as object;
      await save(store, "jobs", [{ ...row, remarks: "Annual service done. Left early, brakes still to do.", last_edit: "2026-12-29T08:00:00.000Z" }], new Date().toISOString());
      assert.equal((await of(castell)).noteChanged, true);
      assert.match((await act(job, { action: "approve" })).body.error!, /changed the note/);
      const { body } = await act(job, { action: "read" });
      assert.equal(body.noteChanged, false);
    });

    test("FR-14 every change is kept in the history with who made it", async () => {
      const { of, act } = await open(make);
      let job = await of(union);
      job = (await act(job, { action: "quantity", line: 2, quantity: 5 }, priya)).body;
      job = (await act(job, { action: "approve" }, marta)).body;
      assert.deepEqual(job.history.map((h) => `${h.who} ${h.what}`), ["Priya Nair set Labour to 5", "Marta Olsen approved the invoice", `Marta Olsen created draft ${job.invoice}`]);
    });

    test("FR-15 two people can't overwrite each other, and two approvals make one draft", async () => {
      const { of, act, drafts } = await open(make);
      const job = await of(castell);
      await act(job, { action: "add", code: "BTN", quantity: 1 }, marta);
      assert.equal((await act(job, { action: "approve" })).status, 409);
      const latest = await of(castell);
      const both = await Promise.all([act(latest, { action: "approve" }, marta), act(latest, { action: "approve" }, jonas)]);
      assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
      assert.equal(drafts().length, 1);
    });

    test("FR-16 when the AI fails, the invoice can still be written by hand", async () => {
      for (const reader of [{ read: async () => { throw new Error("down"); } }, { read: async () => "sorry, I can't" }] as NoteReader[]) {
        const { of, act } = await open(make, reader);
        let job = await of(castell);
        assert.match(job.problem!, /couldn't read/);
        job = (await act(job, { action: "add", code: "SVC", quantity: 1 })).body;
        assert.equal((await act(job, { action: "approve" })).status, 200);
      }
    });
  });
}

describe("wording that could fool the checks", () => {
  const job = { kind: "repair" } as Job;
  const check = async (note: string, quote: string, quantity: number, code = "LAB") => {
    const { lines } = await readNote({ read: async () => [{ code, quantity, quote }] }, { ...job, note }, "none");
    return stateOf(lines[0]!);
  };
  const cases: [string, string, number, string][] = [
    ["On site 4-5 hours.", "5 hours", 5, "quantity"],
    ["On site 4 to 5 hours.", "5 hours", 5, "quantity"],
    ["On site 12 hours.", "2 hours", 2, "quantity"],
    ["On site 2.5 hours.", "5 hours", 5, "quantity"],
    ["On site two hours.", "two hours", 2, "ready"],
    ["On site 2.5 hours.", "2.5 hours", 2.5, "ready"],
    ["On site some hours.", "some hours", 3, "quantity"],
    ["On site 3 hours.", "3 hours", 4, "refused"],
    ["On site 3 hours.", " ", 1, "refused"],
  ];
  for (const [note, quote, quantity, expected] of cases) test(`“${note}” read as “${quote}”, ${quantity}: ${expected}`, async () => assert.equal(await check(note, quote, quantity), expected));
  test("work that wasn't done is never charged without asking", async () => {
    assert.equal(await check("Could not get parts, control board not replaced.", "control board", 1, "CTL"), "quantity");
    assert.equal(await check("Customer wants a price for a door operator.", "door operator", 1, "DOP"), "quantity");
    assert.equal(await check("Callout, doors not closing.", "Callout", 1, "CALL"), "ready");
  });
  test("an item that isn't on the price list is refused", async () => assert.equal(await check("Fitted new handrail.", "Fitted new handrail", 1, "RAIL"), "refused"));
});
