import { cookies } from "next/headers";
import { SESSION_COOKIE, signSession } from "@/lib/session";
import { findUser } from "@/lib/users";

/** Switches between the sample users. A real product would keep its own sign-in here. */
export async function POST(request: Request) {
  const { id } = await request.json().catch(() => ({ id: undefined }));
  const user = findUser(id);
  if (!user) return Response.json({ error: "Unknown sample user." }, { status: 400 });
  (await cookies()).set(SESSION_COOKIE, signSession(user.id), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/" });
  return Response.json({ ok: true });
}
