import { readFile } from "node:fs/promises";
import pg from "pg";

/** Run with the database owner's connection. The app itself signs in as ops_app, which can't bypass row-level security. */
export async function migrate(url: string, appPassword: string) {
  const db = new pg.Client({ connectionString: url });
  await db.connect();
  try {
    const known = await db.query("select 1 from pg_roles where rolname = 'ops_app'");
    await db.query(`${known.rowCount ? "alter" : "create"} role ops_app login password ${pg.escapeLiteral(appPassword)}`);
    for (const [table, file] of [["customers", "001_init.sql"], ["reviews", "002_review.sql"]]) {
      if ((await db.query("select to_regclass($1) as t", [table])).rows[0].t) continue;
      await db.query("begin");
      await db.query(await readFile(new URL(`../migrations/${file}`, import.meta.url), "utf8"));
      await db.query("commit");
    }
  } finally {
    await db.end();
  }
}

if (import.meta.main) {
  const { ADMIN_DATABASE_URL, APP_DB_PASSWORD } = process.env;
  if (!ADMIN_DATABASE_URL || !APP_DB_PASSWORD) throw new Error("Set ADMIN_DATABASE_URL and APP_DB_PASSWORD first.");
  await migrate(ADMIN_DATABASE_URL, APP_DB_PASSWORD);
  console.log("Database is ready.");
}
