import type { Email, Item, Slot, Status } from "./types.ts";

export type Person = { id: string; name: string; email: string };

export interface Crm {
  byEmail(email: string): Promise<Person | undefined>;
  byName(firstName: string, lastName: string): Promise<Person[]>;
  create(p: { firstName: string; lastName: string; email: string; phone?: string }): Promise<Person>;
}
export interface Tasks {
  find(id: string): Promise<string | undefined>;
  create(t: { id: string; title: string; description: string }): Promise<string>;
}
export interface Calendar {
  free(): Promise<Slot[]>;
  find(id: string): Promise<string | undefined>;
  hold(e: { id: string; start: string; title: string }): Promise<string>;
}
export interface Mail {
  inbox(): Promise<Email[]>;
  findSent(messageId: string): Promise<string | undefined>;
  send(m: { messageId: string; to: string; subject: string; body: string }): Promise<string>;
}
export interface Store {
  get(emailId: string): Item | undefined;
  all(): Item[];
  put(item: Item): void;
  /** Moves an item to "running" in one step. False if someone else got there first. */
  claim(emailId: string, from: Status[]): boolean;
}
export type Ports = { crm: Crm; tasks: Tasks; calendar: Calendar; mail: Mail; store: Store };
