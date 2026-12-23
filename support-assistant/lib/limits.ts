/**
 * Per-visitor request limit, held in memory. Each server instance counts separately, so this only
 * slows abuse down. The hard spending cap is the AI Gateway budget on the Vercel project.
 */
const seen = new Map<string, number[]>();

export function allow(key: string, perMinute: number, now = Date.now()): boolean {
  const recent = (seen.get(key) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= perMinute) return false;
  recent.push(now);
  if (seen.size > 5000) seen.clear();
  seen.set(key, recent);
  return true;
}

export const visitorKey = (request: Request) => request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
