// Sample shops for a local run. Refuses to touch a database that already has cards.
import { randomBytes } from "node:crypto";
import { MongoClient } from "mongodb";
import { sha256 } from "../src/core/codes.ts";
import { hashPassword } from "../src/server/auth.ts";
import { cardsIn } from "../src/server/mongo.ts";

const mongo = await new MongoClient(process.env.MONGO_URL!).connect(), db = mongo.db();
if (await cardsIn(db).countDocuments()) { console.error("This database already has cards. Nothing changed."); process.exit(1); }
const password = randomBytes(9).toString("base64url");
for (const [id, shopId, name, role] of [["s-lina", "corner", "Lina", "owner"], ["s-omar", "corner", "Omar", "staff"], ["s-sara", "harbour", "Sara", "staff"]])
  await db.collection<any>("staff").insertOne({ _id: id, shopId, name, role, email: `${name!.toLowerCase()}@example.com`, password: await hashPassword(password) });
for (const [id, shopId, customer, phone, stamps] of [["c-maya", "corner", "Maya", "555 0142", 9], ["c-tariq", "corner", "Tariq", "555 0177", 4], ["c-noor", "harbour", "Noor", "555 0103", 10]] as const) {
  const token = randomBytes(32).toString("base64url");
  await cardsIn(db).insertOne({ _id: id, shopId, customer, phone, stamps, lastCodeStep: 0, walletHash: await sha256(token), events: [] });
  console.log(`${customer}'s card: http://localhost:8080/#card-${token}`);
}
console.log(`Sign in as lina@example.com (owner), omar@example.com or sara@example.com. Password for all three: ${password}`);
await mongo.close();
