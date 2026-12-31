import { makeCode, readCode, sha256, STEP_MS } from "./codes.ts";
import { Refused, type Actor, type Card, type Store } from "./types.ts";

export const GOAL = 10;
export const UNDO_MS = 5 * 60_000;
const isId = (v: unknown): v is string => typeof v === "string" && /^[\w-]{8,64}$/.test(v);
export type CardView = { id: string; customer: string; phone: string; stamps: number };
export type Result = { card: CardView; repeated: boolean };

export function service(store: Store, secret: string, now: () => number = Date.now) {
  if (secret.length < 32) throw new Error("CODE_SECRET must be at least 32 characters");

  // Staff need to recognise a customer, not to take the phone list home.
  const view = (c: Card, who: Actor): CardView => ({
    id: c.id, customer: c.customer, stamps: c.stamps,
    phone: who.role === "owner" ? c.phone : `••• ${c.phone.slice(-3)}`,
  });

  async function change(who: Actor, kind: "stamp" | "redeem", body: unknown): Promise<Result> {
    const { code, requestId } = (body ?? {}) as Record<string, unknown>;
    if (typeof code !== "string" || !isId(requestId))
      throw new Refused(400, "bad_request", "Send a code and a request id.");
    const read = await readCode(secret, code, now());
    if (!read) throw new Refused(400, "bad_code", "This code was not made by us.");

    const before = await store.get(who.shopId, read.cardId);
    if (!before) throw new Refused(404, "not_found", "No such card in this shop.");
    const repeat = (c: Card): Result | null => {
      const e = c.events.find(e => e.requestId === requestId);
      if (!e) return null;
      if (e.kind !== kind || e.codeStep !== read.step) throw new Refused(409, "request_reused", "This request id was used for something else.");
      return { card: view(c, who), repeated: true };
    };
    // A retry is answered before the age check: a slow network must not turn a success into an error.
    const done = repeat(before);
    if (done) return done;
    if (!read.fresh) throw new Refused(410, "code_expired", "This code is too old. Ask for the one on screen now.");

    const after = await store.apply({
      shopId: who.shopId, cardId: read.cardId, requestId, kind, by: who.staffId, at: now(), codeStep: read.step,
      need: kind === "redeem" ? GOAL : 0, delta: kind === "redeem" ? -GOAL : 1,
    });
    if (after) return { card: view(after, who), repeated: false };

    // Nothing was written. Read again to say why.
    const latest = await store.get(who.shopId, read.cardId);
    if (!latest) throw new Refused(404, "not_found", "No such card in this shop.");
    const raced = repeat(latest);
    if (raced) return raced;
    if (latest.lastCodeStep >= read.step) throw new Refused(409, "code_used", "This code was already used.");
    throw new Refused(409, "not_enough", `A free coffee needs ${GOAL} stamps.`);
  }

  async function undo(who: Actor, body: unknown): Promise<Result> {
    const { cardId, stampId, requestId } = (body ?? {}) as Record<string, unknown>;
    if (typeof cardId !== "string" || !isId(stampId) || !isId(requestId)) throw new Refused(400, "bad_request", "Send a card, a stamp and a request id.");
    const repeat = (c: Card): Result | null => {
      const e = c.events.find(e => e.requestId === requestId);
      if (!e) return null;
      if (e.kind !== "undo" || e.undoes !== stampId) throw new Refused(409, "request_reused", "This request id was used for something else.");
      return { card: view(c, who), repeated: true };
    };
    const notLast = () => new Refused(409, "not_last", "Only the last stamp on a card can be undone.");

    const before = await store.get(who.shopId, cardId);
    if (!before) throw new Refused(404, "not_found", "No such card in this shop.");
    const done = repeat(before);
    if (done) return done;
    const stamp = before.events.at(-1);
    if (stamp?.requestId !== stampId || stamp.kind !== "stamp") throw notLast();
    if (stamp.by !== who.staffId) throw new Refused(403, "not_yours", "Only the person who added a stamp can undo it.");
    if (now() - stamp.at > UNDO_MS) throw new Refused(410, "too_late", "A stamp can be undone for five minutes.");

    const after = await store.undo({ shopId: who.shopId, cardId, requestId, kind: "undo", by: who.staffId, at: now(), codeStep: stamp.codeStep, undoes: stampId });
    if (after) return { card: view(after, who), repeated: false };
    const latest = await store.get(who.shopId, cardId);
    const raced = latest && repeat(latest);
    if (raced) return raced;
    throw notLast();
  }

  return {
    undo,
    async cards(who: Actor) { return (await store.list(who.shopId)).map(c => view(c, who)); },
    stamp: (who: Actor, body: unknown) => change(who, "stamp", body),
    redeem: (who: Actor, body: unknown) => change(who, "redeem", body),
    async history(who: Actor) {
      if (who.role !== "owner") throw new Refused(403, "owner_only", "Only the owner can see the history.");
      return (await store.list(who.shopId))
        .flatMap(c => c.events.map(({ kind, by, at }) => ({ customer: c.customer, kind, by, at })))
        .sort((a, b) => b.at - a.at).slice(0, 100);
    },
    /** The customer's phone holds a private link token. It gets a code and its own card, nothing else. */
    async wallet(token: unknown) {
      const card = typeof token === "string" && token.length >= 32 ? await store.byWallet(await sha256(token)) : null;
      if (!card) throw new Refused(404, "not_found", "This card link does not work.");
      return { customer: card.customer, stamps: card.stamps, goal: GOAL, code: await makeCode(secret, card.id, now()), nextIn: STEP_MS - (now() % STEP_MS) };
    },
  };
}
export type Service = ReturnType<typeof service>;
