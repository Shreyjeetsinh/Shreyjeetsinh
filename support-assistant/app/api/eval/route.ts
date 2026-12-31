import { writeDraft } from "@/lib/ai";
import { ask } from "@/lib/assistant";
import { evalCases, grade, replyText } from "@/lib/evals";
import { allow, visitorKey } from "@/lib/limits";
import { findUser } from "@/lib/users";

export const maxDuration = 40;

/** Runs one fixed test question through the same code the chat uses. */
export async function POST(request: Request) {
  if (!allow(`eval:${visitorKey(request)}`, evalCases.length * 2)) return Response.json({ error: "Tests were just run. Wait a minute, then run them again." }, { status: 429 });
  const { id } = await request.json().catch(() => ({}));
  const test = evalCases.find((c) => c.id === id);
  if (!test) return Response.json({ error: "Unknown test." }, { status: 400 });
  const reply = await ask(test.question, findUser(test.as ?? "maya")!, { write: writeDraft });
  return Response.json({ problem: grade(test, reply), kind: reply.kind, writer: reply.writer, answer: replyText(reply), usage: reply.usage });
}
