import assert from "node:assert/strict";
import { test } from "node:test";
import type { LanguageModel } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { ask } from "../lib/assistant";
import { writeDraft } from "../lib/ai";
import type { Draft, DraftWriter } from "../lib/draft";
import { evalCases, grade, replyText } from "../lib/evals";
import { readSession, signSession } from "../lib/session";
import { buildTicket } from "../lib/tickets";
import { allow } from "../lib/limits";
import { users } from "../lib/users";

const [maya, tom, priya] = users;

const modelWriting = (draft: Draft) =>
  new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: "text", text: JSON.stringify(draft) }],
      finishReason: { unified: "stop", raw: undefined },
      usage: { inputTokens: { total: 2000, noCache: 2000, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 200, text: 200, reasoning: undefined } },
      warnings: [],
    }),
  });

const using = (model: LanguageModel): DraftWriter => (question, previous, hits) => writeDraft(question, previous, hits, model);

for (const c of evalCases) {
  test(`answer test: ${c.question}`, async () => {
    const reply = await ask(c.question, users.find((u) => u.id === (c.as ?? "maya"))!);
    assert.equal(grade(c, reply), undefined);
  });
}

test("a model draft that matches the guide is shown with its source and cost", async () => {
  const model = modelWriting({
    covered: true,
    statements: [{ text: "Card payments arrive in 2 business days.", source: "collect-rent-online#payout-time", quote: "Card payments reach your bank account in 2 business days." }],
  });
  const reply = await ask("How long until rent payments arrive in my bank?", maya, { write: using(model) });
  assert.equal(reply.writer, "ai");
  assert.equal(reply.sources[0].key, "collect-rent-online#payout-time");
  assert.ok(reply.usage!.costUsd > 0);
});

test("a draft with a number that isn't in the guide is thrown away", async () => {
  const model = modelWriting({
    covered: true,
    statements: [{ text: "Card payments arrive in 1 business day.", source: "collect-rent-online#payout-time", quote: "Card payments reach your bank account in 2 business days." }],
  });
  const reply = await ask("How long until rent payments arrive in my bank?", maya, { write: using(model) });
  assert.equal(reply.writer, "guide");
  assert.match(reply.rejectedDraft!, /number/);
  assert.match(replyText(reply), /2 business days/);
});

test("a draft with an invented quote or source is thrown away", async () => {
  for (const s of [
    { text: "Payouts are instant.", source: "collect-rent-online#payout-time", quote: "Payouts are always instant for everyone." },
    { text: "Payouts are instant.", source: "made-up#section", quote: "Card payments reach your bank account" },
  ]) {
    const reply = await ask("How long until rent payments arrive in my bank?", maya, { write: using(modelWriting({ covered: true, statements: [s] })) });
    assert.notEqual(reply.writer, "ai");
    assert.ok(reply.rejectedDraft);
  }
});

test("billing answers use the guide's exact words even when a model writes the draft", async () => {
  const model = modelWriting({
    covered: true,
    statements: [{ text: "You can always get your money back.", source: "cancel-and-refunds#refunds", quote: "Yearly plans can be refunded in full within 30 days of payment." }],
  });
  const reply = await ask("Can I get a refund on a yearly plan?", maya, { write: using(model) });
  assert.equal(reply.writer, "guide");
  assert.doesNotMatch(replyText(reply), /always/);
});

test("the model saying the guides don't cover it becomes an 'I don't know'", async () => {
  const reply = await ask("How do I renew a lease?", maya, { write: using(modelWriting({ covered: false, statements: [] })) });
  assert.equal(reply.kind, "unknown");
});

test("a model that fails falls back to the guide", async () => {
  const model = new MockLanguageModelV4({ doGenerate: async () => { throw new Error("no credit"); } });
  const reply = await ask("How do I renew a lease?", maya, { write: using(model) });
  assert.equal(reply.writer, "guide");
});

test("the model is not called for account questions", async () => {
  let calls = 0;
  const model = new MockLanguageModelV4({ doGenerate: async () => { calls++; throw new Error("should not run"); } });
  await ask("What was our last invoice?", maya, { write: using(model) });
  await ask("What was our last invoice?", tom, { write: using(model) });
  assert.equal(calls, 0);
});

test("a changed session cookie is rejected", () => {
  assert.equal(readSession(signSession("priya"))?.id, "priya");
  assert.equal(readSession(signSession("priya").replace("priya", "maya")), undefined);
  assert.equal(readSession("maya"), undefined);
});

test("a ticket carries the whole conversation and goes to the right team", () => {
  const conversation = [
    { from: "user" as const, text: "My boiler contractor can't open the repair request" },
    { from: "assistant" as const, text: "I couldn't find this in our guides." },
    { from: "user" as const, text: "Let me talk to a person" },
  ];
  const ticket = buildTicket(conversation, priya);
  assert.deepEqual(ticket.conversation, conversation);
  assert.equal(ticket.assignee, "Maintenance support");
  assert.equal(ticket.requester.company, "Northgate Homes");
});

test("a visitor over the limit has to wait", () => {
  assert.ok(allow("a", 2, 0) && allow("a", 2, 1));
  assert.equal(allow("a", 2, 2), false);
  assert.ok(allow("a", 2, 61_000));
});
