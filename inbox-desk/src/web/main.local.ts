import { start } from "./app.ts";
import { localClient } from "./client.local.ts";
void localClient().then(start);
