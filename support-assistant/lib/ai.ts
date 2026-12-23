import { generateText, Output, type LanguageModel } from "ai";
import { buildPrompt, draftSchema, instructions, type DraftResult } from "./draft";
import { costUsd, defaultModel, models, type ModelId } from "./pricing";
import type { Hit } from "./search";

/**
 * The one place the server talks to a model. AI_MODEL picks any model the gateway serves,
 * so moving between Claude and OpenAI is a settings change.
 */
const configured = process.env.AI_MODEL ?? defaultModel;

let pausedUntil = 0;

/** Returns undefined whenever the model can't be used. The caller then answers from the guides without it. */
export async function writeDraft(
  question: string,
  previous: string | undefined,
  hits: Hit[],
  model?: LanguageModel,
): Promise<DraftResult | undefined> {
  const available = model || process.env.AI_GATEWAY_API_KEY || process.env.VERCEL;
  if (!available || (!model && Date.now() < pausedUntil)) return undefined;
  try {
    const result = await generateText({
      model: model ?? configured,
      instructions,
      prompt: buildPrompt(question, previous, hits),
      output: Output.object({ schema: draftSchema }),
      reasoning: "low",
      maxOutputTokens: 4000,
      maxRetries: 1,
      abortSignal: AbortSignal.timeout(15_000),
    });
    const input = result.usage.inputTokens ?? 0;
    const output = result.usage.outputTokens ?? 0;
    const priced = configured in models ? (configured as ModelId) : defaultModel;
    return { draft: result.output, usage: { model: configured, input, output, costUsd: costUsd(priced, input, output) } };
  } catch (error) {
    console.error("AI draft failed, answering from the guides", error instanceof Error ? `${error.name}: ${error.message}` : error);
    if (!model) pausedUntil = Date.now() + 60_000;
    return undefined;
  }
}
