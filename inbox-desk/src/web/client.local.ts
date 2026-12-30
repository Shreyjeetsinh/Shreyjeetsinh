import { sampleDesk } from "../core/sample-desk.ts";
import { PLANS } from "../core/sample.ts";
import type { Client } from "./client.ts";

/** The same desk, running inside the page with the saved plans. */
export async function localClient(): Promise<Client> {
  let d = sampleDesk();
  const fill = async () => {
    for (const plan of PLANS) {
      const { problems } = await d.desk.submit(plan);
      if (problems.length) throw new Error(`${plan.emailId}: ${problems}`);
    }
  };
  await fill();
  return {
    live: false,
    state: async () => ({ emails: await d.desk.inbox(), items: d.desk.items(), free: await d.desk.free(), world: structuredClone(d.sim.world) }),
    approve: async (id, { fault, ...edits }) => {
      if (fault) d.sim.faults[fault.system] = fault.type;
      try {
        return await d.desk.approve(id, edits);
      } finally {
        if (fault) delete d.sim.faults[fault.system];
      }
    },
    reject: async (id) => d.desk.reject(id),
    reset: async () => {
      d = sampleDesk();
      await fill();
    },
  };
}
