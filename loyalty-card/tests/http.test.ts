// The real server over HTTP with a real MongoDB. Skipped without MONGO_URL.
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { MongoClient } from "mongodb";
import { makeCode, sha256 } from "../src/core/codes.ts";
import { app } from "../src/server/app.ts";
import { hashPassword } from "../src/server/auth.ts";
import { cardsIn } from "../src/server/mongo.ts";

const url = process.env.MONGO_URL, skip = !url, SECRET = "http-secret-http-secret-http-secret";
let mongo: MongoClient, server: Awaited<ReturnType<typeof app>>, base = "", clock = 0;
const db = () => mongo.db(`loyalty_http_${process.pid}`);
const now = () => Date.now() + clock;

async function call(path: string, body?: unknown, cookie = "", headers: Record<string, string> = { "content-type": "application/json" }) {
  const r = await fetch(base + path, { method: body === undefined ? "GET" : "POST", headers: { ...headers, cookie }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
  return { status: r.status, set: r.headers.get("set-cookie") ?? "", data: await r.json() as any };
}
const signIn = async (who: string) => (await call("/api/sign-in", { email: `${who}@example.com`, password: "right password" })).set.split(";")[0]!;

before(async () => {
  if (skip) return;
  mongo = await new MongoClient(url!).connect();
  const password = await hashPassword("right password");
  for (const [id, shopId, role] of [["omar", "corner", "staff"], ["sara", "harbour", "staff"], ["locked", "corner", "staff"]])
    await db().collection<any>("staff").insertOne({ _id: id, shopId, role, name: id, email: `${id}@example.com`, password });
  await cardsIn(db()).insertOne({ _id: "c-maya", shopId: "corner", customer: "Maya", phone: "555 0142", stamps: 3, lastCodeStep: 0, walletHash: await sha256("t".repeat(43)), events: [] });
  server = await app(db(), SECRET, { secure: true, now });
  await new Promise<void>(ok => server.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => { if (skip) return; server.close(); await db().dropDatabase(); await mongo.close(); });

test("nothing private without signing in", { skip }, async () => {
  for (const [path, body] of [["/api/me"], ["/api/cards"], ["/api/history"], ["/api/stamp", {}], ["/api/redeem", {}], ["/api/undo", {}]] as [string, unknown?][])
    assert.equal((await call(path, body)).status, 401, path);
});
test("the session cookie cannot be read by scripts or sent from other sites", { skip }, async () => {
  const { set } = await call("/api/sign-in", { email: "omar@example.com", password: "right password" });
  for (const part of ["HttpOnly", "SameSite=Strict", "Secure"]) assert.ok(set.includes(part), part);
  const token = /till=([^;]+)/.exec(set)![1]!;
  assert.equal(await db().collection<any>("sessions").countDocuments({ _id: token }), 0, "the raw token must not be stored");
});
test("a stamp works, and another shop gets the same answer as for a missing card", { skip }, async () => {
  const code = await makeCode(SECRET, "c-maya", now()), omar = await signIn("omar"), sara = await signIn("sara");
  const other = await call("/api/stamp", { code, requestId: "request-0", shopId: "corner" }, sara);
  assert.deepEqual([other.status, other.data.code], [404, "not_found"]);
  assert.equal((await call("/api/stamp", { code, requestId: "request-1" }, omar)).data.card.stamps, 4);
});
test("staff cannot open the owner's history", { skip }, async () => {
  assert.equal((await call("/api/history", undefined, await signIn("omar"))).status, 403);
});
test("query objects in place of text are refused", { skip }, async () => {
  assert.equal((await call("/api/sign-in", { email: { $ne: null }, password: { $ne: null } })).status, 400);
  assert.equal((await call("/api/stamp", { code: { $ne: null }, requestId: { $gt: "" } }, await signIn("omar"))).status, 400);
});
test("form posts, broken JSON and large bodies are refused", { skip }, async () => {
  assert.equal((await call("/api/sign-in", "email=a", "", { "content-type": "text/plain" })).status, 415);
  assert.equal((await call("/api/sign-in", "{oops")).status, 400);
  assert.equal((await call("/api/sign-in", "null")).status, 400);
  assert.equal((await call("/api/sign-in", JSON.stringify({ email: "a".repeat(5000) }))).status, 413);
});
test("ten password guesses at once get five tries, then the right password waits too", { skip }, async () => {
  const all = await Promise.all(Array.from({ length: 10 }, (_, i) => call("/api/sign-in", { email: "locked@example.com", password: `guess ${i}` })));
  assert.equal(all.filter(r => r.status === 401).length, 5);
  assert.equal(all.filter(r => r.status === 429).length, 5);
  assert.equal((await call("/api/sign-in", { email: "LOCKED@example.com ", password: "right password" })).status, 429);
});
test("signing out and eight hours both end a session", { skip }, async () => {
  const a = await signIn("omar"), b = await signIn("omar");
  await call("/api/sign-out", {}, a);
  assert.equal((await call("/api/me", undefined, a)).status, 401);
  assert.equal((await call("/api/me", undefined, b)).status, 200);
  clock = 8 * 3600_000 + 1000;
  assert.equal((await call("/api/me", undefined, b)).status, 401);
  clock = 0;
});
