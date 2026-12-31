import { env } from "./env";
import { cleanTitle, subOf, threadOf, type ThreadRef } from "./redditUrl";

// Google results through DataForSEO's normal queue: $0.0006 a search, usually ready within minutes. Posting a task is
// what costs money; reading its result is free for 30 days.

export const PRICE = 0.0006;

/** `account`: nothing will work until the person fixes it (wrong sign-in, no money, a cost limit). `unsure`: the request may have gone through. */
export class SearchError extends Error {
  constructor(message: string, readonly kind: "account" | "unsure" | "other" = "other") {
    super(message);
  }
}

type Task = { id?: string; status_code: number; status_message: string; cost?: number; data?: { tag?: string }; result?: { items?: Item[] | null }[] | null };
type Item = { type: string; rank_absolute?: number; url?: string | null; title?: string | null; description?: string | null; timestamp?: string | null; items?: Item[] | null };

const ACCOUNT = new Set([40100, 40104, 40200, 40201, 40203, 40204, 40210]);
const WAITING = new Set([40601, 40602]);

const plain = (code: number, message: string) =>
  code === 40100 ? "DataForSEO didn't accept the login or password." : code === 40200 || code === 40210 ? "The DataForSEO balance is too low. Add funds, then run again." : code === 40203 ? "Your DataForSEO cost limit was reached." : `DataForSEO: ${message}`;

async function call(path: string, body?: unknown): Promise<{ status_code: number; status_message: string; tasks?: Task[] | null }> {
  const keys = env.dfs();
  if (!keys) throw new SearchError("DataForSEO isn't connected yet.", "account");
  let res: Response;
  try {
    res = await fetch(`${env.dfsBase()}/v3/${path}`, {
      method: body ? "POST" : "GET",
      headers: { authorization: `Basic ${Buffer.from(`${keys.login}:${keys.password}`).toString("base64")}`, "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new SearchError("Couldn't reach DataForSEO.", "unsure");
  }
  if (res.status === 401) throw new SearchError(plain(40100, ""), "account");
  if (res.status === 402) throw new SearchError(plain(40200, ""), "account");
  const json = await res.json().catch(() => null);
  if (!json || typeof json.status_code !== "number") throw new SearchError(`DataForSEO answered ${res.status}.`, "unsure");
  if (json.status_code !== 20000) throw new SearchError(plain(json.status_code, json.status_message), ACCOUNT.has(json.status_code) ? "account" : "other");
  return json;
}

export type Posted = { tag: string; remoteId?: string; error?: string; account?: boolean; cost: number };

/** Queue up to 100 searches. Every one comes back, with its id or what went wrong. */
export async function postSearches(list: { tag: string; query: string }[], where: { location: number; language: string }): Promise<Posted[]> {
  const res = await call(
    "serp/google/organic/task_post",
    list.map((s) => ({
      // "+" and "%" mean something else to their API
      keyword: s.query.replace(/%/g, "%25").replace(/\+/g, "%2B"),
      location_code: where.location,
      language_code: where.language,
      depth: 10,
      tag: s.tag,
      // On by default since December 2026, and doubles the price
      resolve_poisoned_results: false,
    })),
  );
  const got = new Map((res.tasks ?? []).map((t, i) => [t.data?.tag ?? list[i]?.tag, t]));
  return list.map(({ tag }) => {
    const t = got.get(tag);
    if (!t) return { tag, error: "DataForSEO left this one out.", cost: 0 };
    if (t.status_code !== 20100 || !t.id) return { tag, error: plain(t.status_code, t.status_message), account: ACCOUNT.has(t.status_code), cost: t.cost ?? 0 };
    return { tag, remoteId: t.id, cost: t.cost ?? PRICE };
  });
}

export type Found = { ref: ThreadRef; title: string; snippet: string; rank: number; made: number | null };
export type Result = { state: "waiting" } | { state: "failed"; error: string } | { state: "done"; threads: Found[]; subs: string[] };

export async function getSearch(remoteId: string): Promise<Result> {
  const res = await call(`serp/google/organic/task_get/advanced/${encodeURIComponent(remoteId)}`);
  const t = res.tasks?.[0];
  if (!t || WAITING.has(t.status_code)) return { state: "waiting" };
  if (t.status_code === 40102) return { state: "done", threads: [], subs: [] };
  if (t.status_code !== 20000) return { state: "failed", error: plain(t.status_code, t.status_message) };
  return { state: "done", ...readItems(t.result?.[0]?.items ?? []) };
}

/** Google doesn't always know a date, and one in the future is wrong. */
const when = (raw?: string | null) => {
  const at = raw ? Date.parse(raw) : NaN;
  return at > 0 && at <= Date.now() ? at : null;
};

/** Reddit threads among Google's results: the plain ones, and those inside "Discussions and forums". The best rank wins. */
export function readItems(items: Item[]): { threads: Found[]; subs: string[] } {
  const threads = new Map<string, Found>();
  const subs = new Map<string, string>();
  const take = (i: Item, rank: number) => {
    if (!i.url) return;
    const sub = subOf(i.url);
    if (sub) subs.set(sub.toLowerCase(), subs.get(sub.toLowerCase()) ?? sub);
    const ref = threadOf(i.url);
    if (!ref) return;
    const before = threads.get(ref.id);
    if (before && before.rank <= rank) return;
    threads.set(ref.id, { ref, title: cleanTitle(i.title ?? "") || before?.title || "Untitled", snippet: i.description ?? before?.snippet ?? "", rank, made: when(i.timestamp) ?? before?.made ?? null });
  };
  for (const i of items) {
    if (/^(paid|shopping|popular_products)/.test(i.type)) continue;
    const rank = i.rank_absolute ?? 99;
    take(i, rank);
    for (const x of i.items ?? []) take(x, rank);
  }
  return { threads: [...threads.values()], subs: [...subs.values()] };
}

/** Checks the sign-in without spending anything. Gives the balance in dollars. */
export async function balance(): Promise<number> {
  const res = (await call("appendix/user_data")) as unknown as { tasks?: { result?: { money?: { balance?: number } }[] }[] };
  return res.tasks?.[0]?.result?.[0]?.money?.balance ?? 0;
}
