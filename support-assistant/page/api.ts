import { useSyncExternalStore } from "react";
import { ask } from "@/lib/assistant";
import { evalCases, grade, replyText } from "@/lib/evals";
import { buildTicket, type Line } from "@/lib/tickets";
import { findUser, users } from "@/lib/users";
import type * as server from "@/lib/api";
import { claudeWriter } from "./claude";
import { toHash } from "./route";

/** Does in the browser what the API routes do on the server. Safe here only because all the data is made up. */
export type { TestCase, TestResult } from "@/lib/api";

let user = users[0];
const listeners = new Set<() => void>();
export const useUser = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => user);

export const switchUser: typeof server.switchUser = async (id) => {
  user = findUser(id) ?? user;
  listeners.forEach((l) => l());
  return { ok: true };
};

export const askQuestion: typeof server.askQuestion = ({ question, previous, aiPaused }) => ask(question, user, { previous, write: aiPaused ? undefined : claudeWriter() });

export const createTicket: typeof server.createTicket = async (conversation: Line[]) => buildTicket(conversation, user);

export const runTest: typeof server.runTest = async (id) => {
  const test = evalCases.find((c) => c.id === id)!;
  const reply = await ask(test.question, findUser(test.as ?? "maya")!);
  return { problem: grade(test, reply), kind: reply.kind, writer: reply.writer, answer: replyText(reply) };
};

export const guideLink: typeof server.guideLink = (key) => ({ href: toHash(`/help/${key}`), target: "", rel: "" });
