import { writeDraft } from "../lib/ai";
import { ask } from "../lib/assistant";
import { evalCases, grade } from "../lib/evals";
import { findUser } from "../lib/users";

let failed = 0;
for (const c of evalCases) {
  const reply = await ask(c.question, findUser(c.as ?? "maya")!, { write: writeDraft });
  const problem = grade(c, reply);
  if (problem) failed++;
  console.log(`${problem ? "FAIL" : "pass"}  ${c.question}${problem ? `\n      ${problem}` : ""}`);
}
console.log(`\n${evalCases.length - failed} of ${evalCases.length} passed`);
process.exitCode = failed ? 1 : 0;
