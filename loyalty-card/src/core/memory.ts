import type { Card, Store } from "./types.ts";

/** Used by the browser demo and the fast tests. Same rules as mongo.ts. */
export function memoryStore(start: Card[]): Store {
  // Copied one by one. Copying the whole list at once would keep arrays that two cards share.
  const cards = start.map(c => structuredClone(c));
  const find = (shopId: string, id: string) => cards.find(c => c.id === id && c.shopId === shopId);
  const copy = (c: Card | undefined) => (c ? structuredClone(c) : null);
  return {
    async list(shopId) { return structuredClone(cards.filter(c => c.shopId === shopId)); },
    async get(shopId, id) { return copy(find(shopId, id)); },
    async byWallet(hash) { return copy(cards.find(c => c.walletHash === hash)); },
    async apply({ shopId, cardId, need, delta, ...event }) {
      const c = find(shopId, cardId);
      if (!c || c.stamps < need || c.lastCodeStep >= event.codeStep || c.events.some(e => e.requestId === event.requestId)) return null;
      c.stamps += delta; c.lastCodeStep = event.codeStep; c.events.push(event);
      return copy(c);
    },
    async undo({ shopId, cardId, ...event }) {
      const c = find(shopId, cardId), last = c?.events.at(-1);
      if (!c || last?.kind !== "stamp" || last.requestId !== event.undoes) return null;
      c.stamps -= 1; c.events.push(event);
      return copy(c);
    },
  };
}
