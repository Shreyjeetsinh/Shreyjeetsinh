import type { evalCases } from "./evals";
import type { Line, Ticket } from "./tickets";
import type { Reply } from "./types";

/**
 * Everything the screens ask the server for. The single-page build (`npm run build:page`)
 * swaps this file for `page/api.ts`, which does the same work in the browser.
 */
async function post<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error ?? "The assistant didn't answer. Try again.");
  return data;
}

export type TestCase = Pick<(typeof evalCases)[number], "id" | "group" | "question" | "as">;
export type TestResult = { problem?: string; kind: string; writer: string; answer: string };

export const askQuestion = (body: { question: string; previous?: string; aiPaused: boolean }) => post<Reply>("/api/chat", body);
export const createTicket = (conversation: Line[]) => post<Ticket>("/api/ticket", { conversation });
export const runTest = (id: number) => post<TestResult>("/api/eval", { id });
export const switchUser = (id: string) => post<{ ok: true }>("/api/session", { id });

/** Guides open in a new tab, so the conversation stays where it is. */
export const guideLink = (key: string) => ({ href: `/help/${key}`, target: "_blank", rel: "noopener" });
