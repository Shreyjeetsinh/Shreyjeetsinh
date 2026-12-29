/** Talks to the Node.js server. The one-page build swaps this file for client.local.ts. */
export type Api = <T>(method: "GET" | "POST", path: string, options?: { body?: unknown; query?: Record<string, string> }) => Promise<T>;

export const api: Api = async (method, path, { body, query } = {}) => {
  const url = `/api${path}${query ? `?${new URLSearchParams(query)}` : ""}`;
  const reply = await fetch(url, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const data = await reply.json().catch(() => ({ error: "The server sent something unreadable." }));
  if (!reply.ok) throw new Error(data.error);
  return data;
};

export const signIn = (user: string) => api("POST", "/session", { body: { user } });
export const where: "server" | "page" = "server";
