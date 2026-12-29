import { mapBatch } from "./mappers.ts";
import type { Tool, Tools } from "./tools.ts";
import type { Source, Store, SyncRun } from "./types.ts";

const tries = 3;
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function readAll(tool: Tool) {
  const records: unknown[] = [];
  for (let cursor: number | null = 0; cursor !== null; ) {
    const page = await tool.page(cursor);
    records.push(...page.records);
    cursor = page.next;
  }
  return records;
}

/**
 * Reads one tool and saves what changed. Safe to run twice, and safe to run late:
 * a row is only replaced by a newer version of itself. Nothing is written until
 * every page has been read, so a tool that fails halfway leaves the last good data.
 */
export async function syncTool(store: Store, tools: Tools, source: Source, options: { now?: () => Date; backoff?: number } = {}): Promise<SyncRun> {
  const { now = () => new Date(), backoff = 200 } = options;
  let error = "";
  for (let attempt = 1; attempt <= tries; attempt++) {
    try {
      const raw = await readAll(tools[source]);
      return await save(store, source, raw, now().toISOString(), attempt);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
      if (attempt < tries) await wait(backoff * 2 ** (attempt - 1));
    }
  }
  const run: SyncRun = { source, at: now().toISOString(), ok: false, attempts: tries, added: 0, changed: 0, same: 0, older: 0, rejected: [], error };
  await store.addRun(run);
  return run;
}

/** Saves records that were already fetched. Webhook deliveries use this directly. */
export async function save(store: Store, source: Source, raw: unknown[], at: string, attempts = 1): Promise<SyncRun> {
  const { rows, rejected } = mapBatch(source, raw);
  const counts = await store.upsert(source, rows, at);
  const run: SyncRun = { source, at, ok: true, attempts, ...counts, rejected, error: null };
  await store.addRun(run);
  return run;
}
