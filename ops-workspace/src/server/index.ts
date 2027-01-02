import { createHmac, timingSafeEqual } from "node:crypto";
import express, { type NextFunction, type Request, type Response } from "express";
import pg from "pg";
import { handle } from "../core/api.ts";
import { toDay } from "../core/dates.ts";
import { sampleTools, savedReader, users } from "../core/sample.ts";
import { syncTool } from "../core/sync.ts";
import { sources, type Store } from "../core/types.ts";
import { PostgresStore } from "../store/postgres.ts";

export function createApp(store: Store, secret: string, backoff?: number) {
  const app = express();
  const tools = sampleTools(toDay(Date.now()));

  const sign = (id: string) => `${id}.${createHmac("sha256", secret).update(id).digest("base64url")}`;
  const read = (cookie = "") => {
    const value = decodeURIComponent(/(?:^|; )session=([^;]+)/.exec(cookie)?.[1] ?? "");
    const id = value.split(".")[0]!;
    const expected = Buffer.from(sign(id));
    const given = Buffer.from(value);
    return given.length === expected.length && timingSafeEqual(given, expected) ? users.find((u) => u.id === id) : undefined;
  };

  app.disable("x-powered-by");
  app.use(express.json({ limit: "20kb" }));

  // The demo lets you pick a person. A real product replaces this with its own sign-in.
  app.post("/api/session", (req, res) => {
    const user = users.find((u) => u.id === req.body?.user);
    if (!user) return void res.status(400).json({ error: "Unknown person." });
    res.cookie("session", sign(user.id), { httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production" }).json({ user });
  });

  app.use("/api", async (req, res) => {
    const user = read(req.headers.cookie);
    if (!user) return void res.status(401).json({ error: "Sign in first." });
    const { status, body } = await handle({ method: req.method, path: req.path, query: req.query as Record<string, string>, body: req.body }, { store, tools, reader: savedReader, user, today: toDay(Date.now()), backoff });
    res.status(status).json(body);
  });

  app.use(express.static(new URL("../../dist/app", import.meta.url).pathname));
  app.use((error: Error & { status?: number }, _req: Request, res: Response, _next: NextFunction) => {
    const status = error.status && error.status < 500 ? error.status : 500;
    if (status === 500) console.error(error);
    res.status(status).json({ error: status === 500 ? "Something failed on our side. Nothing was saved." : "That request isn't valid." });
  });
  return { app, ready: () => Promise.all(sources.map((s) => syncTool(store, tools, s))) };
}

if (import.meta.main) {
  const { DATABASE_URL, SESSION_SECRET, PORT = "3000" } = process.env;
  if (!DATABASE_URL || !SESSION_SECRET) throw new Error("Set DATABASE_URL and SESSION_SECRET first.");
  const { app, ready } = createApp(new PostgresStore(new pg.Pool({ connectionString: DATABASE_URL }), "corrie"), SESSION_SECRET);
  await ready();
  app.listen(Number(PORT), () => console.log(`http://localhost:${PORT}`));
}
