import { MongoClient } from "mongodb";
import { app } from "./app.ts";

const { MONGO_URL, CODE_SECRET, PORT = "8080", INSECURE_COOKIE } = process.env;
if (!MONGO_URL || !CODE_SECRET) { console.error("Set MONGO_URL and CODE_SECRET."); process.exit(1); }
const mongo = await new MongoClient(MONGO_URL).connect();
const server = await app(mongo.db(), CODE_SECRET, { secure: INSECURE_COOKIE !== "1" });
server.listen(Number(PORT), () => console.log(`Listening on ${PORT}`));
process.on("SIGTERM", () => server.close(() => void mongo.close().then(() => process.exit(0))));
