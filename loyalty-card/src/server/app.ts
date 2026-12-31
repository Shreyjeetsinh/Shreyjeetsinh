import { createServer, type IncomingMessage } from "node:http";
import { readFile } from "node:fs/promises";
import type { Db } from "mongodb";
import { service } from "../core/service.ts";
import { Refused } from "../core/types.ts";
import { auth } from "./auth.ts";
import { mongoStore } from "./mongo.ts";

async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  if (!req.headers["content-type"]?.startsWith("application/json")) throw new Refused(415, "json_only", "Send JSON.");
  let text = "";
  for await (const part of req) { text += part; if (text.length > 4096) throw new Refused(413, "too_large", "Too large."); }
  try { const v = JSON.parse(text); if (v && typeof v === "object" && !Array.isArray(v)) return v; } catch {}
  throw new Refused(400, "bad_request", "That is not a JSON object.");
}
const tokenOf = (req: IncomingMessage) => /(?:^|;\s*)till=([\w-]{43})(?:;|$)/.exec(req.headers.cookie ?? "")?.[1];

export async function app(db: Db, secret: string, opts: { secure: boolean; now?: () => number }) {
  const cards = service(await mongoStore(db), secret, opts.now);
  const login = await auth(db, opts.now);
  const cookie = (v: string, age: number) => `till=${v}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${opts.secure ? "; Secure" : ""}`;

  return createServer(async (req, res) => {
    const send = (status: number, data: unknown, headers: Record<string, string> = {}) => {
      res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff", ...headers });
      res.end(JSON.stringify(data));
    };
    const route = `${req.method} ${(req.url ?? "/").split("?")[0]}`;
    try {
      switch (route) {
        case "GET /healthz": await db.command({ ping: 1 }); return send(200, { ok: true });
        case "GET /": {
          const html = await readFile("dist/app.html", "utf8");
          res.writeHead(200, { "content-type": "text/html; charset=utf-8", "x-frame-options": "DENY", "referrer-policy": "no-referrer" });
          return res.end(html);
        }
        case "POST /api/sign-in": {
          const b = await body(req); const { token, ...me } = await login.signIn(b.email, b.password);
          return send(200, me, { "set-cookie": cookie(token, 8 * 3600) });
        }
        case "POST /api/sign-out": await login.signOut(tokenOf(req)); return send(200, { ok: true }, { "set-cookie": cookie("", 0) });
        case "POST /api/wallet": return send(200, await cards.wallet((await body(req)).token));
        // Everything below needs a signed-in person. The shop comes from the session, never from the request.
        case "GET /api/me": { const w = await login.who(tokenOf(req)); return send(200, { name: w.name, role: w.role }); }
        case "GET /api/cards": return send(200, await cards.cards(await login.who(tokenOf(req))));
        case "GET /api/history": return send(200, await cards.history(await login.who(tokenOf(req))));
        case "POST /api/stamp": return send(200, await cards.stamp(await login.who(tokenOf(req)), await body(req)));
        case "POST /api/redeem": return send(200, await cards.redeem(await login.who(tokenOf(req)), await body(req)));
        case "POST /api/undo": return send(200, await cards.undo(await login.who(tokenOf(req)), await body(req)));
        default: return send(404, { code: "not_found", message: "No such page." });
      }
    } catch (e) {
      if (e instanceof Refused) return send(e.status, { code: e.code, message: e.message });
      console.error(JSON.stringify({ severity: "ERROR", route, message: e instanceof Error ? e.message : "unknown" }));
      return send(500, { code: "error", message: "Something went wrong on our side." });
    }
  });
}
