import { handle } from "../core/api.ts";
import { toDay } from "../core/dates.ts";
import { sampleTools, savedReader, users } from "../core/sample.ts";
import { syncTool } from "../core/sync.ts";
import { sources } from "../core/types.ts";
import { MemoryStore } from "../store/memory.ts";
import type { Api } from "./client.ts";

/** Runs the same API code inside the page, on sample data, with no server. */
const store = new MemoryStore();
const today = toDay(Date.now());
const tools = sampleTools(today);
let user = users[0]!;
const ready = Promise.all(sources.map((s) => syncTool(store, tools, s)));

export const api: Api = async <T,>(method: "GET" | "POST", path: string, { body, query }: Parameters<Api>[2] = {}) => {
  await ready;
  const reply = await handle({ method, path, body, query }, { store, tools, reader: savedReader, user, today });
  // Copied, because a real reply never shares objects with the server.
  const data = structuredClone(reply.body) as T & { error: string };
  if (reply.status !== 200) throw new Error(data.error);
  return data as T;
};

export async function signIn(id: string) {
  user = users.find((u) => u.id === id)!;
}
export const where = "page";
