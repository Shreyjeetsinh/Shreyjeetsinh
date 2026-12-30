import { desk, memoryStore } from "./desk.ts";
import { linear } from "./linear.ts";
import type { Ports } from "./ports.ts";
import { pretend } from "./pretend.ts";
import { PRICES } from "./sample.ts";
import { twenty } from "./twenty.ts";

/** The real Twenty and Linear clients, pointed at stand-ins. */
export function sampleDesk(store: Ports["store"] = memoryStore()) {
  const sim = pretend();
  const crm = twenty({ url: "https://crm.example", key: "sample", http: sim.http });
  const tasks = linear({ key: "sample", teamId: "sample", http: sim.http });
  return { sim, desk: desk({ crm, tasks, calendar: sim.calendar, mail: sim.mail, store }, PRICES) };
}
