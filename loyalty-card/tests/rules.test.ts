// The same rules run against the in-memory store and, when MONGO_URL is set, a real MongoDB.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { MongoClient } from "mongodb";
import { makeCode, sha256, STEP_MS } from "../src/core/codes.ts";
import { memoryStore } from "../src/core/memory.ts";
import { service } from "../src/core/service.ts";
import type { Actor, Card, Store } from "../src/core/types.ts";
import { cardsIn, mongoStore } from "../src/server/mongo.ts";

const SECRET = "test-secret-test-secret-test-secret";
const omar: Actor = { staffId: "s-omar", shopId: "corner", name: "Omar", role: "staff" };
const lina: Actor = { staffId: "s-lina", shopId: "corner", name: "Lina", role: "owner" };
const sara: Actor = { staffId: "s-sara", shopId: "harbour", name: "Sara", role: "staff" };
const TOKEN = "t".repeat(43);
const card = async (stamps: number): Promise<Card> => ({ id: "c-maya", shopId: "corner", customer: "Maya", phone: "555 0142", stamps, lastCodeStep: 0, walletHash: await sha256(TOKEN), events: [] });

const mongo = process.env.MONGO_URL ? await new MongoClient(process.env.MONGO_URL).connect() : null;
let n = 0; const made: string[] = [];
after(async () => { for (const d of made) await mongo!.db(d).dropDatabase(); await mongo?.close(); });
const stores: [string, (c: Card) => Promise<Store>][] = [["memory", async c => memoryStore([c])]];
if (mongo) stores.push(["mongodb", async ({ id, ...c }) => {
  const name = `loyalty_test_${process.pid}_${n++}`; made.push(name);
  const s = await mongoStore(mongo.db(name)); await cardsIn(mongo.db(name)).insertOne({ _id: id, ...c }); return s;
}]);

for (const [name, make] of stores) {
  const setup = async (stamps: number) => {
    let t = 1_800_000_000_000;
    const store = await make(await card(stamps));
    const s = service(store, SECRET, () => t);
    return { s, code: () => makeCode(SECRET, "c-maya", t), wait: (ms: number) => { t += ms; }, card: async () => (await store.get("corner", "c-maya"))! };
  };
  const refused = (p: Promise<unknown>, code: string) => assert.rejects(p, { code });
  const it = (title: string, fn: () => Promise<void>) => test(`${name}: ${title}`, fn);

  it("a stamp is added and recorded", async () => {
    const x = await setup(3);
    const r = await x.s.stamp(omar, { code: await x.code(), requestId: "request-1" });
    assert.equal(r.card.stamps, 4);
    assert.deepEqual((await x.card()).events.map(e => [e.kind, e.by]), [["stamp", "s-omar"]]);
  });
  it("a retry gives the same answer and one stamp, even after the code has expired", async () => {
    const x = await setup(3), body = { code: await x.code(), requestId: "request-1" };
    await x.s.stamp(omar, body); x.wait(10 * STEP_MS);
    assert.deepEqual(await x.s.stamp(omar, body).then(r => [r.card.stamps, r.repeated]), [4, true]);
  });
  it("twenty tills with one code add one stamp", async () => {
    const x = await setup(3), code = await x.code();
    const all = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => x.s.stamp(omar, { code, requestId: `request-${i}` })));
    assert.equal(all.filter(r => r.status === "fulfilled").length, 1);
    assert.equal((await x.card()).stamps, 4);
  });
  it("one request sent twenty times at once adds one stamp and never fails", async () => {
    const x = await setup(3), body = { code: await x.code(), requestId: "request-1" };
    const all = await Promise.all(Array.from({ length: 20 }, () => x.s.stamp(omar, body)));
    assert.equal(all.filter(r => !r.repeated).length, 1);
    assert.equal((await x.card()).stamps, 4);
  });
  it("a screenshot of an old code is refused", async () => {
    const x = await setup(3), code = await x.code(); x.wait(2 * STEP_MS);
    await refused(x.s.stamp(omar, { code, requestId: "request-1" }), "code_expired");
  });
  it("a code from the future is refused", async () => {
    const x = await setup(3), code = await makeCode(SECRET, "c-maya", 1_800_000_000_000 + 5 * STEP_MS);
    await refused(x.s.stamp(omar, { code, requestId: "request-1" }), "code_expired");
  });
  it("an edited or homemade code is refused", async () => {
    const x = await setup(3), code = await x.code();
    for (const bad of [code.replace("c-maya", "c-noor"), code.slice(0, -1) + (code.endsWith("A") ? "B" : "A"), await makeCode("x".repeat(32), "c-maya", 1_800_000_000_000), "", "a.b.c"])
      await refused(x.s.stamp(omar, { code: bad, requestId: "request-1" }), "bad_code");
  });
  it("staff of another shop cannot use or see the card", async () => {
    const x = await setup(10), code = await x.code();
    await refused(x.s.stamp(sara, { code, requestId: "request-1" }), "not_found");
    await refused(x.s.redeem(sara, { code, requestId: "request-2" }), "not_found");
    assert.deepEqual(await x.s.cards(sara), []);
    assert.equal((await x.card()).stamps, 10);
  });
  it("a reward needs ten stamps and is given once", async () => {
    const x = await setup(9);
    await refused(x.s.redeem(omar, { code: await x.code(), requestId: "request-1" }), "not_enough");
    await x.s.stamp(omar, { code: await x.code(), requestId: "request-2" }); x.wait(STEP_MS);
    const code = await x.code();
    const all = await Promise.allSettled([1, 2, 3, 4, 5].map(i => x.s.redeem(omar, { code, requestId: `redeem-${i}` })));
    assert.equal(all.filter(r => r.status === "fulfilled").length, 1);
    assert.equal((await x.card()).stamps, 0);
  });
  it("a request id cannot be reused for something else", async () => {
    const x = await setup(12), code = await x.code();
    await x.s.stamp(omar, { code, requestId: "request-1" });
    await refused(x.s.redeem(omar, { code, requestId: "request-1" }), "request_reused");
  });
  it("only the owner sees history and full phone numbers", async () => {
    const x = await setup(3);
    await refused(x.s.history(omar), "owner_only");
    assert.equal((await x.s.cards(omar))[0]!.phone, "••• 142");
    assert.equal((await x.s.cards(lina))[0]!.phone, "555 0142");
  });
  it("the customer's link shows their own card and nothing private", async () => {
    const x = await setup(3);
    assert.deepEqual(Object.keys(await x.s.wallet(TOKEN)).sort(), ["code", "customer", "goal", "nextIn", "stamps"]);
    await refused(x.s.wallet("u".repeat(43)), "not_found");
    await refused(x.s.wallet({ $ne: null }), "not_found");
  });
  const stamped = async () => {
    const x = await setup(3); await x.s.stamp(omar, { code: await x.code(), requestId: "stamp-001" });
    return { ...x, undo: (who = omar, requestId = "undo-0001") => x.s.undo(who, { cardId: "c-maya", stampId: "stamp-001", requestId }) };
  };
  it("undo removes the stamp and keeps both records", async () => {
    const x = await stamped();
    assert.equal((await x.undo()).card.stamps, 3);
    assert.deepEqual((await x.card()).events.map(e => e.kind), ["stamp", "undo"]);
  });
  it("undo sent twenty times, or by twenty requests at once, removes one stamp", async () => {
    const x = await stamped();
    const same = await Promise.all(Array.from({ length: 20 }, () => x.undo()));
    assert.equal(same.filter(r => !r.repeated).length, 1);
    const y = await stamped();
    const all = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => y.undo(omar, `undo-many-${i}`)));
    assert.equal(all.filter(r => r.status === "fulfilled").length, 1);
    assert.deepEqual([(await x.card()).stamps, (await y.card()).stamps], [3, 3]);
  });
  it("undo is refused for other staff, other shops, late requests and unknown stamps", async () => {
    const x = await stamped();
    await refused(x.undo(lina), "not_yours");
    await refused(x.undo(sara), "not_found");
    await refused(x.s.undo(omar, { cardId: "c-maya", stampId: "stamp-999", requestId: "undo-0001" }), "not_last");
    await refused(x.s.undo(omar, { cardId: { $ne: null }, stampId: "stamp-001", requestId: "undo-0001" }), "bad_request");
    x.wait(5 * 60_000 + 1);
    await refused(x.undo(), "too_late");
    assert.equal((await x.card()).stamps, 4);
  });
  it("undo is refused after a newer stamp, and for a free coffee", async () => {
    const x = await stamped(); x.wait(STEP_MS);
    await x.s.stamp(omar, { code: await x.code(), requestId: "stamp-002" });
    await refused(x.undo(), "not_last");
    const y = await setup(10);
    await y.s.redeem(omar, { code: await y.code(), requestId: "redeem-01" });
    await refused(y.s.undo(omar, { cardId: "c-maya", stampId: "redeem-01", requestId: "undo-0001" }), "not_last");
  });
  it("an undo does not make the used code work again", async () => {
    const x = await setup(3), code = await x.code();
    await x.s.stamp(omar, { code, requestId: "stamp-001" });
    await x.s.undo(omar, { cardId: "c-maya", stampId: "stamp-001", requestId: "undo-0001" });
    await refused(x.s.stamp(omar, { code, requestId: "stamp-002" }), "code_used");
  });
}

test("memory: cards built from the same defaults keep separate histories", async () => {
  // Found on screen: a stamp for Maya also appeared in Tariq's history, because both sample cards shared one array.
  const shared = { ...(await card(3)), events: [] };
  const s = service(memoryStore([shared, { ...shared, id: "c-tariq", customer: "Tariq" }]), SECRET, () => 1_800_000_000_000);
  await s.stamp(omar, { code: await makeCode(SECRET, "c-maya", 1_800_000_000_000), requestId: "request-1" });
  assert.deepEqual((await s.history(lina)).map(e => e.customer), ["Maya"]);
});
