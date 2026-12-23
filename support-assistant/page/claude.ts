import { useSyncExternalStore } from "react";
import { buildPrompt, draftSchema, instructions, type DraftWriter } from "@/lib/draft";

/**
 * Where this page is opened as a Claude artifact by someone signed in to Claude, the page can ask
 * Claude through that person's own account. Nobody's API key is in the page. It stays off until they turn it on.
 */
type Sample = { json(input: string, options?: { cache?: boolean; signal?: AbortSignal }): Promise<unknown> };
declare global {
  interface Window {
    claude?: { use(name: "sample"): Promise<Sample | null> };
  }
}

let sample: Sample | null = null;
let state = { available: false, on: false, problem: "" };
const listeners = new Set<() => void>();
const set = (next: Partial<typeof state>) => {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
};

window.claude?.use("sample").then(
  (s) => {
    sample = s;
    set({ available: !!s });
  },
  () => {},
);

export const useClaude = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => state);
export const turnClaude = (on: boolean) => set({ on, problem: "" });

const format = `Reply with JSON only, in this shape:
{"covered": boolean, "statements": [{"text": "one plain sentence or one step", "source": "the id of the section it comes from", "quote": "the exact words in that section that support it"}]}`;

const askClaude: DraftWriter = async (question, previous, hits) => {
  try {
    const answer = await sample!.json(`${instructions}\n\n${format}\n\n${buildPrompt(question, previous, hits)}`, { cache: false, signal: AbortSignal.timeout(45_000) });
    const draft = draftSchema.parse(answer);
    set({ problem: "" });
    return { draft };
  } catch (error) {
    const refused = (error as { code?: string })?.code === "not_granted";
    set(refused ? { on: false, problem: "Claude wasn't allowed to answer, so answers are quoted from the guides." } : { problem: "Claude didn't give a usable answer that time, so the guide was quoted instead." });
    return undefined;
  }
};

export const claudeWriter = () => (state.on && sample ? askClaude : undefined);
