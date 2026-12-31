import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import type { Db } from "mongodb";
import { Refused, type Actor, type Role } from "../core/types.ts";

type Staff = { _id: string; email: string; shopId: string; name: string; role: Role; password: string };
type Session = { _id: string; staffId: string; expires: Date };
type Tries = { _id: string; count: number; expires: Date };
const HOURS_8 = 8 * 3600_000, WINDOW = 15 * 60_000, MAX_TRIES = 5;
const sha = (s: string) => createHash("sha256").update(s).digest("base64url");
const derive = (password: string, salt: Buffer) => new Promise<Buffer>((ok, no) =>
  scrypt(password, salt, 32, { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 2 ** 20 }, (e, k) => (e ? no(e) : ok(k))));

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString("base64url")}.${(await derive(password, salt)).toString("base64url")}`;
}

export async function auth(db: Db, now: () => number = Date.now) {
  const staff = db.collection<Staff>("staff"), sessions = db.collection<Session>("sessions"), tries = db.collection<Tries>("tries");
  await staff.createIndex({ email: 1 }, { unique: true });
  await sessions.createIndex({ expires: 1 }, { expireAfterSeconds: 0 });
  await tries.createIndex({ expires: 1 }, { expireAfterSeconds: 0 });
  const nobody = await hashPassword(randomBytes(16).toString("hex"));

  return {
    async signIn(email: unknown, password: unknown) {
      if (typeof email !== "string" || typeof password !== "string" || email.length > 200 || password.length > 200)
        throw new Refused(400, "bad_request", "Send an email and a password.");
      const mail = email.trim().toLowerCase();
      // Counted before the password is checked, so parallel guesses cannot slip past the limit.
      const key = sha(`${mail}|${Math.floor(now() / WINDOW)}`);
      const t = await tries.findOneAndUpdate({ _id: key }, { $inc: { count: 1 }, $setOnInsert: { expires: new Date(now() + 2 * WINDOW) } }, { upsert: true, returnDocument: "after" });
      if (t!.count > MAX_TRIES) throw new Refused(429, "too_many_tries", "Too many tries. Wait 15 minutes.");
      const person = await staff.findOne({ email: mail });
      // An unknown email does the same work, so timing does not reveal who has an account.
      const [salt, want] = (person?.password ?? nobody).split(".") as [string, string];
      const ok = timingSafeEqual(await derive(password, Buffer.from(salt, "base64url")), Buffer.from(want, "base64url"));
      if (!person || !ok) throw new Refused(401, "wrong_login", "Wrong email or password.");
      await tries.deleteOne({ _id: key });
      const token = randomBytes(32).toString("base64url");
      await sessions.insertOne({ _id: sha(token), staffId: person._id, expires: new Date(now() + HOURS_8) });
      return { token, name: person.name, role: person.role };
    },
    async who(token: string | undefined): Promise<Actor> {
      const s = token ? await sessions.findOne({ _id: sha(token) }) : null;
      const p = s && s.expires.getTime() > now() ? await staff.findOne({ _id: s.staffId }) : null;
      if (!p) throw new Refused(401, "sign_in", "Please sign in.");
      return { staffId: p._id, shopId: p.shopId, name: p.name, role: p.role };
    },
    async signOut(token: string | undefined) { if (token) await sessions.deleteOne({ _id: sha(token) }); },
  };
}
