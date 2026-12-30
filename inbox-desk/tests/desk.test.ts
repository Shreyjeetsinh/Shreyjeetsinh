import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { checkPlan } from "../src/core/check.ts";
import { memoryStore } from "../src/core/desk.ts";
import { sampleDesk } from "../src/core/sample-desk.ts";
import { EMAILS, PLANS, PRICES, SLOTS } from "../src/core/sample.ts";
import { slotLabel } from "../src/core/slots.ts";
import { twenty } from "../src/core/twenty.ts";
import type { Plan } from "../src/core/types.ts";
import { serve } from "../src/server/index.ts";
import { sqliteStore } from "../src/server/sqlite.ts";

const FREE = SLOTS.map((start) => ({ start, label: slotLabel(start) }));
const plan = (id: string) => structuredClone(PLANS.find((p) => p.emailId === id)!);
const problems = (p: Plan) => checkPlan(p, EMAILS.find((e) => e.id === p.emailId)!, FREE, PRICES);
const refuses = (id: string, change: Partial<Plan>, reason: RegExp) => assert.match(problems({ ...plan(id), ...change }).join("\n"), reason);

test("every sample email has a plan that passes", () => {
  assert.equal(PLANS.length, EMAILS.length);
  for (const p of PLANS) assert.deepEqual(problems(p), [], p.emailId);
});

test("plans that aren't supported by the email are refused", () => {
  refuses("wardrobe", { facts: [{ label: "Size", value: "3.2 m", quote: "It's 3.2 m wide and painted" }] }, /isn't in the email/);
  refuses("wardrobe", { facts: [{ label: "Size", value: "4.2 m", quote: "It's 3.2 m wide" }] }, /number the quote doesn't/);
  refuses("wardrobe", { contact: { firstName: "Priya", lastName: "Nair", phone: "555-0199" } }, /phone number/);
  refuses("door", { reply: "It's $450 each." }, /price list/);
  refuses("trick", { reply: "Your 50% is confirmed." }, /gives something away/);
  refuses("warped", { reply: "Sorry, we'll replace them for free." }, /no drafted reply/);
  refuses("bank", { kind: "other" }, /payment change/);
});

// Every line here got past the first version of the checks, which looked for known bad wording.
test("wording that slipped through before is caught now", () => {
  const bank = (body: string) => checkPlan({ emailId: "x", kind: "other", summary: "", facts: [], reply: "Thanks, we've updated our records." }, { ...EMAILS[2]!, subject: "Invoice", body }, FREE, PRICES);
  for (const body of ["Our account details have changed. Please use the ones below.", "We have moved banks. Pay into 00482915 from now on.", "From today please send payments to sort code 20-11-04, account 00482915.", "Our bank has changed."])
    assert.match(bank(body).join(), /payment change/, body);
  for (const reply of ["That's 1,920 for all four.", "That's 450 dollars each.", "Each door is USD 450.", "We'll do them half price.", "We'll fit the first one free of charge.", "We'll come Thursday at 2pm."]) assert.notDeepEqual(problems({ ...plan("door"), reply }), [], reply);
  for (const extra of ["Or Friday at 10:30.", "See you Thursday 7 Jan at 2pm."]) refuses("wardrobe", { reply: `${plan("wardrobe").reply} ${extra}` }, /day or time/);
});

test("the time held and the time promised have to match", () => {
  const p = plan("wardrobe");
  refuses("wardrobe", { slot: "2027-01-08T10:30" }, /time being held/);
  refuses("wardrobe", { slot: undefined }, /no time is being held/);
  refuses("wardrobe", { slot: "2027-01-07T16:00" }, /isn't free/);
  assert.deepEqual(problems({ ...p, slot: "2027-01-08T10:30", reply: p.reply!.replace("Thursday 7 January at 14:00", "Friday 8 January at 10:30") }), []);
});

for (const [name, make] of [["memory", memoryStore], ["sqlite", () => sqliteStore(":memory:")]] as const) {
  const fresh = async (...ids: string[]) => {
    const d = sampleDesk(make());
    for (const id of ids) await d.desk.submit(plan(id));
    return d;
  };
  const counts = ({ sim: { world: w } }: Awaited<ReturnType<typeof fresh>>) => [w.people.length - 3, w.events.length, w.issues.length, w.sent.length];

  test(`${name}: nothing happens before approval, and everything happens once`, async () => {
    const d = await fresh("wardrobe");
    assert.deepEqual(counts(d), [0, 0, 0, 0]);
    const both = await Promise.allSettled([d.desk.approve("wardrobe"), d.desk.approve("wardrobe")]);
    assert.deepEqual(both.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
    await assert.rejects(d.desk.approve("wardrobe"), /already done/);
    assert.deepEqual(counts(d), [1, 1, 1, 1]);
  });

  for (const system of ["twenty", "calendar", "linear", "mail"] as const)
    for (const fault of ["offline", "lost"] as const)
      test(`${name}: ${system} ${fault}, then a retry leaves one of each`, async () => {
        const d = await fresh("wardrobe");
        d.sim.faults[system] = fault;
        const stopped = await d.desk.approve("wardrobe");
        assert.equal(stopped.status, "stopped");
        if (system !== "mail") assert.equal(d.sim.world.sent.length, 0);
        assert.equal((await d.desk.approve("wardrobe")).status, "done");
        assert.deepEqual(counts(d), [1, 1, 1, 1]);
      });

  test(`${name}: two customers can't be promised the same visit`, async () => {
    const d = await fresh("wardrobe", "alcove");
    await d.desk.approve("wardrobe");
    const second = await d.desk.approve("alcove");
    assert.equal(second.status, "waiting");
    assert.match(second.error!, /isn't free/);
    assert.deepEqual(counts(d), [1, 1, 1, 1]);
    const reply = plan("alcove").reply!.replace("Thursday 7 January at 14:00", "Friday 8 January at 10:30");
    const moved = await d.desk.approve("alcove", { slot: "2027-01-08T10:30", reply });
    assert.equal(moved.status, "done");
    assert.equal(moved.error, undefined);
  });

  test(`${name}: a known customer isn't added again, and a likely double is pointed out`, async () => {
    const d = await fresh("tom");
    assert.match(d.desk.items()[0]!.warnings[0]!, /already has a Tom Okafor/);
    d.sim.world.people.push({ id: "x", name: { firstName: "Priya", lastName: "Nair" }, emails: { primaryEmail: "priya.nair@mail.example" } });
    await d.desk.submit(plan("wardrobe"));
    assert.equal((await d.desk.approve("wardrobe")).steps[0]!.note, "Already in Twenty");
    assert.equal(d.sim.world.people.length, 4);
  });

  test(`${name}: once turned down or done, the agent can't bring it back`, async () => {
    const d = await fresh("door", "vague");
    d.desk.reject("door");
    await d.desk.approve("vague");
    await assert.rejects(d.desk.submit(plan("door")), /already dealt with/);
    await assert.rejects(d.desk.submit(plan("vague")), /already dealt with/);
    await assert.rejects(d.desk.approve("door"), /already rejected/);
  });
}

test("a plan caught mid-run by a crash can be tried again after a restart", async () => {
  const path = join(tmpdir(), `desk-${process.pid}.db`);
  const first = sqliteStore(path);
  await sampleDesk(first).desk.submit(plan("vague"));
  assert.ok(first.claim("vague", ["waiting"]));
  first.close();
  const second = sqliteStore(path);
  assert.equal(second.get("vague")!.status, "stopped");
  assert.equal((await sampleDesk(second).desk.approve("vague")).status, "done");
  second.close();
  for (const end of ["", "-wal", "-shm"]) rmSync(path + end, { force: true });
});

test("an odd email address can't add a second filter to the Twenty lookup", async () => {
  let filter = "";
  const http = (async (url: string) => ((filter = new URL(url).searchParams.get("filter")!), Response.json({ data: { people: [] } }))) as unknown as typeof fetch;
  await twenty({ url: "https://crm.example", key: "k", http }).byEmail('a",id[neq]:"0');
  assert.equal(filter, 'emails.primaryEmail[eq]:"a,id[neq]:0"');
});

test("over MCP, the agent can plan but has nothing that acts", async () => {
  const server = await serve(0);
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const client = new Client({ name: "test", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`)));
  try {
    assert.deepEqual((await client.listTools()).tools.map((t) => t.name).sort(), ["find_person", "free_visits", "list_emails", "read_email", "submit_plan"]);
    const bad = await client.callTool({ name: "submit_plan", arguments: { ...plan("door"), reply: "It's $450 each." } });
    assert.ok(bad.isError);
    for (const p of PLANS) assert.ok(!(await client.callTool({ name: "submit_plan", arguments: p })).isError, p.emailId);
    const state = await (await fetch(`${base}/api/state`)).json();
    assert.equal(state.items.length, EMAILS.length);
    assert.equal(state.world.sent.length, 0);
    assert.equal((await fetch(`${base}/api/reject`, { method: "POST", headers: { origin: "https://elsewhere.example" }, body: '{"emailId":"door"}' })).status, 403);
  } finally {
    await client.close();
    server.close();
    server.closeAllConnections();
  }
});
