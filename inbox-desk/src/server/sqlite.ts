import { DatabaseSync } from "node:sqlite";
import type { Store } from "../core/ports.ts";
import type { Item } from "../core/types.ts";

export function sqliteStore(path: string): Store & { close(): void } {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000; CREATE TABLE IF NOT EXISTS items (email_id TEXT PRIMARY KEY, status TEXT NOT NULL, item TEXT NOT NULL) STRICT");
  // Anything still "running" belonged to a process that died. It can be tried again safely.
  db.prepare("UPDATE items SET status = 'stopped' WHERE status = 'running'").run();
  const read = (r: any): Item => ({ ...JSON.parse(r.item), status: r.status });
  return {
    get: (id) => {
      const row = db.prepare("SELECT status, item FROM items WHERE email_id = ?").get(id);
      return row && read(row);
    },
    all: () => db.prepare("SELECT status, item FROM items").all().map(read),
    put: (item) => void db.prepare("INSERT INTO items VALUES (?, ?, ?) ON CONFLICT (email_id) DO UPDATE SET status = excluded.status, item = excluded.item").run(item.emailId, item.status, JSON.stringify(item)),
    claim: (id, from) => db.prepare(`UPDATE items SET status = 'running' WHERE email_id = ? AND status IN (${from.map(() => "?").join()})`).run(id, ...from).changes === 1,
    close: () => db.close(),
  };
}
