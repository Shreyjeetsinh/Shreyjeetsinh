import type { Source } from "./types.ts";

/** What the workspace needs from a connected tool. A real connector implements this with the tool's REST API. */
export interface Tool {
  page(cursor: number): Promise<{ records: unknown[]; next: number | null }>;
}
export interface InvoicingTool extends Tool {
  /** Sending the same requestId again returns the first draft instead of making another. */
  createDraft(draft: { customerId: string; jobId: string; amount: number; lines: { name: string; quantity: number; amount: number }[]; requestId: string }): Promise<{ id: string }>;
}
export type Tools = Record<Exclude<Source, "invoicing">, Tool> & { invoicing: InvoicingTool };

export class ToolOffline extends Error {}
