// WebCrypto only, so the same file runs in Node and in the browser demo.
const enc = new TextEncoder();
const b64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
export const STEP_MS = 30_000;
export const stepAt = (now: number) => Math.floor(now / STEP_MS);

async function mac(secret: string, text: string) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64(await crypto.subtle.sign("HMAC", key, enc.encode(text)));
}
export async function sha256(text: string) { return b64(await crypto.subtle.digest("SHA-256", enc.encode(text))); }

function same(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function makeCode(secret: string, cardId: string, now: number) {
  const step = stepAt(now);
  return `${cardId}.${step}.${await mac(secret, `code|${cardId}|${step}`)}`;
}

/** Returns the card and time step, or null when the code is forged, altered, too old or from the future. */
export async function readCode(secret: string, code: string, now: number) {
  const m = /^([a-z0-9-]{1,40})\.(\d{1,12})\.([\w-]{43})$/.exec(code);
  if (!m) return null;
  const [, cardId, stepText, given] = m as unknown as [string, string, string, string];
  const step = Number(stepText);
  if (!same(given, await mac(secret, `code|${cardId}|${step}`))) return null;
  const age = stepAt(now) - step;
  return { cardId, step, fresh: age === 0 || age === 1 };
}
