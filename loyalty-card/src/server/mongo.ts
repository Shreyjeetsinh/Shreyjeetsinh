import type { Collection, Db } from "mongodb";
import type { Card, Store } from "../core/types.ts";

type Doc = Omit<Card, "id"> & { _id: string };
const card = (d: Doc | null): Card | null => { if (!d) return null; const { _id, ...rest } = d; return { id: _id, ...rest }; };
export const cardsIn = (db: Db): Collection<Doc> => db.collection<Doc>("cards");

export async function mongoStore(db: Db): Promise<Store> {
  const cards = cardsIn(db);
  await cards.createIndex({ shopId: 1, customer: 1 });
  await cards.createIndex({ walletHash: 1 }, { unique: true });
  return {
    async list(shopId) { return (await cards.find({ shopId }).sort({ customer: 1 }).toArray()).map(d => card(d)!); },
    async get(shopId, id) { return card(await cards.findOne({ _id: id, shopId })); },
    async byWallet(walletHash) { return card(await cards.findOne({ walletHash })); },
    // The checks and the write are one statement, so two tills cannot both pass the checks.
    // The history lives in the same document, so a stamp can never be saved without its record.
    async apply({ shopId, cardId, need, delta, ...event }) {
      return card(await cards.findOneAndUpdate(
        { _id: cardId, shopId, stamps: { $gte: need }, lastCodeStep: { $lt: event.codeStep }, "events.requestId": { $ne: event.requestId } },
        { $inc: { stamps: delta }, $set: { lastCodeStep: event.codeStep }, $push: { events: event } },
        { returnDocument: "after" },
      ));
    },
    // After the first undo, the last record is the undo itself, so a second one matches nothing.
    async undo({ shopId, cardId, ...event }) {
      const last = (field: string) => ({ $arrayElemAt: [`$events.${field}`, -1] });
      return card(await cards.findOneAndUpdate(
        { _id: cardId, shopId, $expr: { $and: [{ $eq: [last("requestId"), { $literal: event.undoes }] }, { $eq: [last("kind"), "stamp"] }] } },
        { $inc: { stamps: -1 }, $push: { events: event } },
        { returnDocument: "after" },
      ));
    },
  };
}
