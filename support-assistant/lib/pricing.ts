/** US dollars per million tokens, from the Vercel AI Gateway model list, 23 December 2026. */
export const models = {
  "anthropic/claude-haiku-5.5": { label: "Claude Haiku 5.5", input: 0.1, output: 0.5 },
  "anthropic/claude-sonnet-5.6": { label: "Claude Sonnet 5.6", input: 2, output: 10 },
} as const;

export type ModelId = keyof typeof models;

export const defaultModel: ModelId = "anthropic/claude-haiku-5.5";

export const costUsd = (model: ModelId, input: number, output: number) =>
  (input * models[model].input + output * models[model].output) / 1_000_000;

/** Tokens per question used for estimates: 8 help sections and instructions in, a short cited answer and its reasoning out. */
export const estimate = { input: 2500, output: 500 };
