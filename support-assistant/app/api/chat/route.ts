import { z } from "zod";
import { writeDraft } from "@/lib/ai";
import { ask } from "@/lib/assistant";
import { allow, visitorKey } from "@/lib/limits";
import { currentUser } from "@/lib/session";

export const maxDuration = 40;

const body = z.object({
  question: z.string().trim().min(1).max(500),
  previous: z.string().max(500).optional(),
  aiPaused: z.boolean().optional(),
});

export async function POST(request: Request) {
  if (!allow(`chat:${visitorKey(request)}`, 20)) return Response.json({ error: "That's a lot of questions at once. Wait a minute, then ask again." }, { status: 429 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Type a question of up to 500 characters." }, { status: 400 });
  const { question, previous, aiPaused } = parsed.data;
  return Response.json(await ask(question, await currentUser(), { previous, write: aiPaused ? undefined : writeDraft }));
}
