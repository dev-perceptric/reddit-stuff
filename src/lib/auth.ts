import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { env } from "./env";

// One person, one password. The cookie is a signed date, so nothing is stored and a new password signs everyone out.
export const COOKIE = "rs_session";
export const DAYS = 30;

const same = (a: string, b: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());
const sign = (until: string) => createHmac("sha256", `session:${env.password()}`).update(until).digest("base64url");

export function makeSession(now = Date.now()) {
  const until = String(now + DAYS * 86_400_000);
  return `${until}.${sign(until)}`;
}

export function validSession(value: string | undefined, now = Date.now()): boolean {
  if (!env.password() || !value) return false;
  const [until, sig] = value.split(".");
  return !!sig && same(sig, sign(until)) && Number(until) > now;
}

let tries: number[] = [];
/** Ten wrong passwords in 15 minutes and everyone waits. */
export function tryPassword(given: string, now = Date.now()): "ok" | "wrong" | "wait" {
  tries = tries.filter((t) => t > now - 15 * 60_000);
  if (tries.length >= 10) return "wait";
  if (env.password() && same(given, env.password())) return "ok";
  tries.push(now);
  return "wrong";
}

export function validToken(header: string | null): boolean {
  const t = env.extensionToken();
  return !!t && !!header?.startsWith("Bearer ") && same(header.slice(7).trim(), t);
}
