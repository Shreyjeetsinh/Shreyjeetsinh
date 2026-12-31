import { z } from "zod";
import { allow, visitorKey } from "@/lib/limits";
import { currentUser } from "@/lib/session";
import { buildTicket } from "@/lib/tickets";

const body = z.object({
  conversation: z.array(z.object({ from: z.enum(["user", "assistant"]), text: z.string().max(4000) })).min(1).max(60),
});

/** The demo returns the ticket to the browser. In a live product this also posts it to Zapier, n8n or the help desk. */
export async function POST(request: Request) {
  if (!allow(`ticket:${visitorKey(request)}`, 10)) return Response.json({ error: "Too many tickets at once. Wait a minute, then try again." }, { status: 429 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "The ticket needs a conversation." }, { status: 400 });
  return Response.json(buildTicket(parsed.data.conversation, await currentUser()));
}
