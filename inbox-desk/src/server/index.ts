import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { Refused } from "../core/desk.ts";
import { sampleDesk } from "../core/sample-desk.ts";
import { mcpFor } from "./mcp.ts";
import { sqliteStore } from "./sqlite.ts";

/** One process: the agent connects at /mcp, the owner works at /. Everything restarts empty, like the sample systems. */
export function serve(port: number) {
  const { sim, desk } = sampleDesk(sqliteStore(":memory:"));
  const read = async (req: IncomingMessage) => {
    let raw = "";
    for await (const chunk of req) if ((raw += chunk).length > 100_000) throw new Refused("Too large.");
    return raw ? JSON.parse(raw) : {};
  };
  const server = createServer(async (req, res) => {
    const send = (status: number, body: unknown, type = "application/json") => res.writeHead(status, { "content-type": type }).end(type === "application/json" ? JSON.stringify(body) : (body as string));
    try {
      // Stops another website from driving this server through the owner's browser.
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? "")) return send(403, { error: "Wrong host" });
      if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) return send(403, { error: "Wrong origin" });
      const path = new URL(req.url!, "http://x").pathname;
      if (path === "/mcp") {
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
        res.on("close", () => void transport.close());
        await mcpFor(desk).connect(transport);
        return await transport.handleRequest(req, res, req.method === "POST" ? await read(req) : undefined);
      }
      if (path === "/") return send(200, readFileSync(new URL("../../dist/local.html", import.meta.url), "utf8"), "text/html; charset=utf-8");
      if (path === "/api/state") return send(200, { emails: await desk.inbox(), items: desk.items(), free: await desk.free(), world: sim.world });
      if (req.method !== "POST") return send(404, { error: "Not found" });
      const { emailId, reply, slot, fault } = await read(req);
      if (path === "/api/approve") {
        if (fault) sim.faults[fault.system as "linear"] = fault.type;
        return send(200, await desk.approve(emailId, { reply, slot }).finally(() => fault && delete sim.faults[fault.system as "linear"]));
      }
      if (path === "/api/reject") return send(200, desk.reject(emailId));
      return send(404, { error: "Not found" });
    } catch (e) {
      if (e instanceof Refused) return send(409, { error: e.message });
      console.error(e);
      if (!res.headersSent) send(500, { error: "Something went wrong" });
    }
  });
  return new Promise<typeof server>((ok) => server.listen(port, "127.0.0.1", () => ok(server)));
}

if (process.argv[1] === import.meta.filename) {
  const port = Number(process.env.PORT ?? 4870);
  await serve(port);
  console.log(`Owner's screen: http://localhost:${port}\nConnect Claude Code: claude mcp add --transport http inbox-desk http://localhost:${port}/mcp`);
}
