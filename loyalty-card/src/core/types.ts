export type Role = "owner" | "staff";
export type Actor = { staffId: string; shopId: string; name: string; role: Role };
export type Kind = "stamp" | "redeem" | "undo";
export type CardEvent = { requestId: string; kind: Kind; by: string; at: number; codeStep: number; undoes?: string };
export type Card = {
  id: string; shopId: string; customer: string; phone: string;
  stamps: number; lastCodeStep: number; walletHash: string; events: CardEvent[];
};
export type Change = CardEvent & { shopId: string; cardId: string; need: number; delta: number };

export type Undo = CardEvent & { shopId: string; cardId: string; undoes: string };

export interface Store {
  list(shopId: string): Promise<Card[]>;
  /** Always scoped by shop, so a card from another shop looks like a card that does not exist. */
  get(shopId: string, cardId: string): Promise<Card | null>;
  byWallet(walletHash: string): Promise<Card | null>;
  /** One atomic step: applies only if the request is new, the code is unused and there are enough stamps. */
  apply(change: Change): Promise<Card | null>;
  /** One atomic step: removes a stamp only if it is still the last thing that happened on the card. */
  undo(change: Undo): Promise<Card | null>;
}

export class Refused extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}
