export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
export type Args = { [k: string]: Json };

export type Run = {
  id: string; tenant: string; agent: string; input: Args; status: 'queued' | 'running' | 'waiting' | 'done' | 'failed';
  output: Json; error: string | null; worker: string | null; fence: string; budget_micros: string; spent_micros: string;
};
export type Step = {
  seq: number; kind: 'model' | 'tool' | 'approval'; name: string; state: 'intended' | 'waiting' | 'done';
  request: Args; result: Json; tries: number; failures: number; worker: string | null; started_at: Date; finished_at: Date | null;
};

/** What the model wants next: one tool call, or the final answer. */
export type Decision = { type: 'call'; tool: string; args: Args } | { type: 'final'; output: Json };
export type Model = {
  next(ctx: { run: Run; steps: Step[]; tools: Tool[]; signal: AbortSignal }): Promise<{ decision: Decision; costMicros: number }>;
};

/**
 * How to recover when a call was sent and the answer never arrived:
 *  retry  - send it again with the same key. For reads, and for services that honour an idempotency key.
 *  lookup - ask the service whether it already has our key, and send only if it doesn't.
 *  ask    - nobody can tell, so a person decides.
 */
export type Tool = {
  name: string;
  description: string;
  parameters: Args;
  recovery: 'retry' | 'lookup' | 'ask';
  /** Throws if the arguments are wrong. The message goes back to the model. */
  check(args: Args): void;
  /** `worker` is for the service's own logs, so a stray call can be traced. */
  call(args: Args, ctx: { key: string; tenant: string; worker?: string; signal: AbortSignal }): Promise<Json>;
  find?(key: string, ctx: { tenant: string; signal: AbortSignal }): Promise<Json | undefined>;
};

export type Verdict = { verdict: 'allow' } | { verdict: 'ask'; why: string } | { verdict: 'deny'; why: string };
export type Policy = (call: { tool: string; args: Args }, run: Run, steps: Step[]) => Verdict;
export type Agent = { name: string; model: Model; tools: Tool[]; policy: Policy; maxSteps: number };

/** The service said no and nothing happened. The model is told. Any other error means the outcome is unknown. */
export class Refused extends Error {}
/** Another worker owns this run now. Stop without writing anything. */
export class LostLease extends Error {}
