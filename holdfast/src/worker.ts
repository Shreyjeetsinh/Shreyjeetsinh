import { setTimeout as wait } from 'node:timers/promises';
import { drive, LIMITS, type Limits } from './engine.ts';
import type { Store } from './store.ts';
import { LostLease, type Agent, type Run } from './types.ts';

export type WorkerOptions = { name: string; agents: Agent[]; concurrency: number; leaseMs: number; pollMs?: number; limits?: Partial<Limits> };

export class Worker {
  store: Store; o: WorkerOptions; limits: Limits;
  active = new Map<Promise<void>, AbortController>();
  stats = { claimed: 0, done: 0, failed: 0, waiting: 0, sleeping: 0, lost: 0, errors: 0 };
  #stop = new AbortController();
  #loop?: Promise<void>;

  constructor(store: Store, o: WorkerOptions) {
    this.store = store; this.o = o; this.limits = { ...LIMITS, ...o.limits };
    // A lookup is only safe once the last request can no longer be in flight.
    if (this.limits.callTimeoutMs >= o.leaseMs) this.limits.callTimeoutMs = Math.floor(o.leaseMs * 0.8);
  }
  start() { this.#loop = this.#poll(); return this; }

  /** Takes no new runs and lets the current ones finish. What's left is picked up by another worker. */
  async stop(graceMs = 20_000) {
    this.#stop.abort();
    await this.#loop;
    await Promise.race([Promise.allSettled(this.active.keys()), wait(graceMs, undefined, { ref: false })]);
    for (const c of this.active.values()) c.abort();
    await Promise.allSettled(this.active.keys());
  }

  async #poll() {
    const idle = this.o.pollMs ?? 50;
    while (!this.#stop.signal.aborted) {
      const free = this.o.concurrency - this.active.size;
      let got: Run[] = [];
      const asked = performance.now();
      if (free > 0) {
        try { got = await this.store.claim(this.o.name, free, this.o.leaseMs); }
        catch { this.stats.errors++; await this.#nap(250); continue; } // the database is away; keep trying
      }
      for (const run of got) {
        this.stats.claimed++;
        const ac = new AbortController();
        const job = this.#work(run, ac, asked).finally(() => this.active.delete(job));
        this.active.set(job, ac);
      }
      if (this.active.size >= this.o.concurrency) await Promise.race([...this.active.keys(), this.#nap(1000)]);
      else if (!got.length) await this.#nap(idle * (0.5 + Math.random()));
    }
  }
  #nap(ms: number) { return wait(ms, undefined, { signal: this.#stop.signal }).catch(() => {}); }

  async #work(run: Run, ac: AbortController, asked: number) {
    const { leaseMs, name } = this.o;
    const agent = this.o.agents.find(a => a.name === run.agent);
    let until = asked + leaseMs; // counted from before the request, so it always ends before the database's copy
    const beat = setInterval(async () => {
      const t = performance.now();
      try { await this.store.renew(run, leaseMs); until = t + leaseMs; }
      catch (e) { if (e instanceof LostLease || performance.now() > until) ac.abort(); }
    }, leaseMs / 3);
    try {
      if (!agent) { await this.store.finish(run, { error: `No agent called ${run.agent}.` }); this.stats.failed++; return; }
      const end = await drive({ store: this.store, agent, run, worker: name, signal: ac.signal, limits: this.limits,
        stillMine: () => !ac.signal.aborted && performance.now() < until });
      this.stats[end]++;
    } catch (e) {
      // Nothing to clean up: the lease runs out and the journal says where to carry on.
      if (e instanceof LostLease) this.stats.lost++; else this.stats.errors++;
    } finally { clearInterval(beat); }
  }
}
