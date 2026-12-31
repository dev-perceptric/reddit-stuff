"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { AiError, checkClaude, readProduct } from "@/lib/ai";
import { COOKIE, DAYS, makeSession, tryPassword, validSession } from "@/lib/auth";
import { balance, SearchError } from "@/lib/dataforseo";
import { run } from "@/lib/db";
import { lastRun, startRun, tick } from "@/lib/jobs";
import { account, RedditError } from "@/lib/redditApi";
import { safeGet } from "@/lib/safefetch";
import { saveSettings, setMeta } from "@/lib/settings";
import { addSearch, addSub, approveAll, getProduct, Oops, posted, saveProduct, setSearch, setSub, skip, suggest, unpost, type State } from "@/lib/store";
import type { Done } from "@/components/client";

/** Signed in, then the work, then one plain sentence about how it went. */
async function act(fn: () => Promise<string | void> | string | void): Promise<Done> {
  if (!validSession((await cookies()).get(COOKIE)?.value)) redirect("/login");
  try {
    const ok = await fn();
    revalidatePath("/", "layout");
    return ok ? { ok } : null;
  } catch (e) {
    if (e instanceof AiError || e instanceof SearchError) return { error: e.message, ...(e.kind === "account" ? { fix: "settings" as const } : { retry: true }) };
    if (e instanceof RedditError) return { error: e.message, retry: true };
    if (e instanceof Oops) return { error: e.message };
    console.error("[action]", e);
    return { error: "Something went wrong. The app's log says what.", retry: true };
  }
}

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const lines = (f: FormData, k: string) => [...new Set(str(f, k).split("\n").map((s) => s.trim()).filter(Boolean))].slice(0, 30);
const state = (f: FormData): State => (str(f, "state") === "approved" ? "approved" : "rejected");

export async function signIn(_: Done, f: FormData): Promise<Done> {
  const r = tryPassword(String(f.get("password") ?? ""));
  if (r === "wait") return { error: "Too many wrong passwords. Wait 15 minutes." };
  if (r === "wrong") return { error: "That password isn't right. It's APP_PASSWORD in your .env.local file." };
  const secure = (await headers()).get("x-forwarded-proto") === "https";
  (await cookies()).set(COOKIE, makeSession(), { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: DAYS * 86_400 });
  redirect("/");
}

export async function signOut() {
  (await cookies()).delete(COOKIE);
  redirect("/login");
}

/** Reads the product's page, or the words pasted in its place, and fills in the profile. */
export async function readPage(_: Done, f: FormData): Promise<Done> {
  return act(async () => {
    let url = str(f, "url");
    let text = str(f, "text");
    if (url && !/^https?:\/\//i.test(url)) url = `https://${url}`;
    if (!url && !text) throw new Oops("Give a link, or describe the product.");
    if (!text) {
      let html = "";
      try {
        html = (await safeGet(url, { maxBytes: 3_000_000, timeoutMs: 20_000, accept: "text/html" })).body.toString("utf8");
      } catch (e) {
        throw new Oops(`${e instanceof Error ? e.message : "That page didn't open"}. Describe the product in the second box instead.`);
      }
      const desc = [...html.matchAll(/<meta[^>]+(?:description|og:title)["'][^>]*content=["']([^"']+)/gi)].map((m) => m[1]).join("\n");
      text = `${desc}\n${html.replace(/<(script|style|svg|noscript)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ")}`.replace(/\s+/g, " ").trim();
      if (text.length < 200) throw new Oops("That page has almost no text without a browser. Describe the product in the second box instead.");
    }
    const p = await readProduct({ url, text: text.slice(0, 60_000) });
    const old = getProduct();
    saveProduct({ ...p, url, relation: old?.relation || "I built it", notes: old?.notes ?? "" });
    return "Done. Check the profile below and fix what's off.";
  });
}

export async function saveProfile(_: Done, f: FormData): Promise<Done> {
  return act(() => {
    saveProduct({ url: getProduct()?.url ?? "", name: str(f, "name"), summary: str(f, "summary"), audience: str(f, "audience"), problems: lines(f, "problems"), competitors: lines(f, "competitors"), keywords: lines(f, "keywords"), relation: str(f, "relation"), notes: str(f, "notes") });
    setMeta("voice", str(f, "voice").replace(/\r/g, "").slice(0, 12_000));
    return "Saved.";
  });
}

export async function suggestAction(): Promise<Done> {
  return act(async () => {
    const n = await suggest();
    return n.subs + n.searches ? `${n.subs} communities and ${n.searches} searches to look over.` : "Nothing new to suggest.";
  });
}

export const approveAllAction = async (): Promise<Done> => act(() => {
  approveAll();
  return "Approved.";
});
export const setSubAction = async (_: Done, f: FormData): Promise<Done> => act(() => setSub(str(f, "name"), state(f)));
export const setSearchAction = async (_: Done, f: FormData): Promise<Done> => act(() => setSearch(Number(str(f, "id")), state(f)));

export async function addSubAction(_: Done, f: FormData): Promise<Done> {
  return act(() => {
    if (!addSub(str(f, "name"), "approved", "you")) throw new Oops("That's already here, or isn't a community name.");
    return "Added.";
  });
}

export async function addSearchAction(_: Done, f: FormData): Promise<Done> {
  return act(() => {
    if (!addSearch(str(f, "query"), "approved")) throw new Oops("Type a search that isn't here yet.");
    return "Added. It runs with the next search.";
  });
}

export async function runNow(): Promise<Done> {
  return act(async () => {
    await startRun("manual");
    void tick();
    return lastRun()?.state === "failed" ? undefined : "Searching Google. Results take a few minutes.";
  });
}

export async function scoreNow(): Promise<Done> {
  return act(async () => {
    setMeta("ai:wait", "0");
    run("update threads set tries = 0 where score is null");
    await tick();
  });
}

export const skipAction = async (_: Done, f: FormData): Promise<Done> => act(() => skip(str(f, "id"), str(f, "on") === "1"));
export const unpostAction = async (_: Done, f: FormData): Promise<Done> => act(() => unpost(Number(str(f, "id"))));

export async function linkAction(_: Done, f: FormData): Promise<Done> {
  return act(() => {
    if (!str(f, "url")) throw new Oops("Paste the comment's link.");
    posted(str(f, "thread"), "", str(f, "url"));
    return "Link saved.";
  });
}

export async function signupsAction(_: Done, f: FormData): Promise<Done> {
  return act(() => {
    const n = Number(str(f, "signups"));
    if (!Number.isInteger(n) || n < 0 || n > 100_000) throw new Oops("Use a whole number.");
    run("update replies set signups = ? where id = ?", n, Number(str(f, "id")));
    return "Saved.";
  });
}

export async function settingsAction(_: Done, f: FormData): Promise<Done> {
  return act(() => {
    const n = (k: string, lo: number, hi: number, what: string) => {
      const v = Number(str(f, k));
      if (!str(f, k) || !Number.isFinite(v) || v < lo || v > hi) throw new Oops(`${what} goes from ${lo} to ${hi}.`);
      return v;
    };
    const language = str(f, "language").toLowerCase();
    if (!/^[a-z]{2}(-[a-z]{2})?$/.test(language)) throw new Oops("The language is a code like en.");
    saveSettings({ hour: Math.floor(n("hour", 0, 23, "The hour")), minScore: Math.round(n("minScore", 0, 100, "The score")), aiCap: n("aiCap", 0.1, 100, "The AI limit"), location: Math.floor(n("location", 1, 99_999_999, "The country code")), language });
    return "Saved.";
  });
}

export async function testAction(_: Done, f: FormData): Promise<Done> {
  return act(async () => {
    const what = str(f, "what");
    if (what === "claude") return `Works (${await checkClaude()}).`;
    if (what === "dfs") return `Works. Balance $${(await balance()).toFixed(2)}.`;
    const a = await account();
    return `Works. u/${a.user}: ${a.days} days, ${a.karma} karma.${a.risky ? " Reddit is strict with accounts under 30 days or 150 karma: take part without your product first." : ""}`;
  });
}
