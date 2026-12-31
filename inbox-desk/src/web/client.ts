import type { Fault, System, World } from "../core/pretend.ts";
import type { Email, Item, Slot } from "../core/types.ts";

export type State = { emails: Email[]; items: Item[]; free: Slot[]; world: World };
export type Approval = { reply?: string; slot?: string; fault?: { system: System; type: Fault } };
export interface Client {
  live: boolean;
  state(): Promise<State>;
  approve(emailId: string, a: Approval): Promise<Item>;
  reject(emailId: string): Promise<Item>;
  reset?(): Promise<void>;
}

const call = async (path: string, body?: object) => {
  const res = await fetch(path, body && { method: "POST", body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
};
export const httpClient: Client = {
  live: true,
  state: () => call("/api/state"),
  approve: (emailId, a) => call("/api/approve", { emailId, ...a }),
  reject: (emailId) => call("/api/reject", { emailId }),
};
