import pg from "pg";
import { gapsSql } from "../src/store/postgres.ts";
import { migrate } from "./migrate.ts";

/** Times the worklist query on a large workspace, with and without the index it relies on. Use a throwaway database. */
const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error("Set TEST_DATABASE_URL first.");
await migrate(url, "test-only");
const appUrl = new URL(url);
appUrl.username = "ops_app";
appUrl.password = "test-only";
const owner = new pg.Client({ connectionString: url });
const app = new pg.Client({ connectionString: appUrl.href });
await owner.connect();
await app.connect();

const jobs = 200_000;
await owner.query("select set_config('app.workspace', 'bench', false)");
for (const table of ["customers", "jobs", "invoices", "tickets"]) await owner.query(`delete from ${table} where workspace_id = 'bench'`);
await owner.query("insert into customers select 'bench', 'C-' || n, 'Customer ' || n, current_date + (n % 365)::int, 100000, now(), now() from generate_series(1, 2000) n");
await owner.query(
  `insert into jobs select 'bench', 'J-' || n, 'C-' || (n % 2000 + 1), null, case when n % 9 = 0 then 'breakdown' else 'service' end, 'finished',
     current_date - (n % 730)::int, current_date - (n % 730)::int, null, 30000, now(), now() from generate_series(1, $1::int) n`, [jobs]);
await owner.query(
  `insert into invoices select 'bench', 'INV-' || n, 'C-' || (n % 2000 + 1), 'J-' || n, 'paid', current_date - (n % 730)::int, current_date, 30000, now(), now()
   from generate_series(1, $1::int) n where n % 2000 <> 0`, [jobs]);
await owner.query("insert into tickets select 'bench', 'T-' || n, 'C-' || (n % 2000 + 1), 'Ticket', 'normal', 'closed', current_date, null, now(), now() from generate_series(1, 20000) n");
await owner.query("analyze");

await app.query("select set_config('app.workspace', 'bench', false)");
const today = new Date().toISOString().slice(0, 10);
async function time(label: string) {
  const runs: number[] = [];
  let found = 0;
  for (let i = 0; i < 9; i++) {
    const start = performance.now();
    found = (await app.query(gapsSql, [today])).rowCount!;
    runs.push(performance.now() - start);
  }
  console.log(`${label}: ${runs.sort((a, b) => a - b)[4]!.toFixed(0)} ms (median of 9, ${found} items from ${jobs.toLocaleString("en")} jobs)`);
}
await time("As shipped");
await owner.query("begin; drop index jobs_breakdowns; commit");
await time("Without the breakdown index");
await owner.query("create index jobs_breakdowns on jobs (workspace_id, customer_id, finished_on) where kind = 'breakdown'");
await owner.end();
await app.end();
