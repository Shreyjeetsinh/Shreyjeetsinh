import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { findUser, users, type User } from "./users";

export const SESSION_COOKIE = "lintel_demo_user";

const secret = process.env.SESSION_SECRET ?? randomBytes(32).toString("hex");

const signature = (id: string) => createHmac("sha256", secret).update(id).digest("base64url");

export const signSession = (id: string) => `${id}.${signature(id)}`;

export function readSession(value: string | undefined): User | undefined {
  const [id, given] = (value ?? "").split(".");
  if (!id || !given) return undefined;
  const a = Buffer.from(given);
  const b = Buffer.from(signature(id));
  return a.length === b.length && timingSafeEqual(a, b) ? findUser(id) : undefined;
}

/** A visitor with no valid session gets the first sample user. */
export async function currentUser(): Promise<User> {
  return readSession((await cookies()).get(SESSION_COOKIE)?.value) ?? users[0];
}
