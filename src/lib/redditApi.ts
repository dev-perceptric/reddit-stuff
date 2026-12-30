import { env } from "./env";

// Reddit's own Data API, read only. Off until Reddit has approved the app and its keys are in the settings file. It adds
// posts from the last hours, checks communities exist, reads their rules, and sees when a reply was removed. It never posts.

export class RedditError extends Error {
  constructor(message: string, readonly status = 0) {
    super(message);
  }
}

let token: { value: string; until: number } | null = null;
let notBefore = 0;
const agent = (user: string) => `web:reddit-stuff:0.1 (by /u/${user})`;

async function sign(): Promise<{ value: string; user: string }> {
  const k = env.reddit();
  if (!k) throw new RedditError("Reddit's API isn't connected.");
  if (token && token.until > Date.now() + 60_000) return { value: token.value, user: k.user };
  const res = await fetch("https://www.reddit.com/api/v1/access_token", {
    method: "POST",
    headers: { authorization: `Basic ${Buffer.from(`${k.id}:${k.secret}`).toString("base64")}`, "content-type": "application/x-www-form-urlencoded", "user-agent": agent(k.user) },
    body: "grant_type=client_credentials",
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  const json = await res?.json().catch(() => null);
  if (!res?.ok || !json?.access_token) throw new RedditError("Reddit didn't accept the app's keys. Check them, and that Reddit approved the app.", res?.status);
  token = { value: json.access_token, until: Date.now() + (json.expires_in ?? 3600) * 1000 };
  return { value: token.value, user: k.user };
}

async function get<T>(path: string): Promise<T> {
  if (Date.now() < notBefore) throw new RedditError("Reddit asked us to slow down. Trying again later.", 429);
  const { value, user } = await sign();
  const res = await fetch(`https://oauth.reddit.com${path}${path.includes("?") ? "&" : "?"}raw_json=1`, { headers: { authorization: `Bearer ${value}`, "user-agent": agent(user) }, redirect: "manual", signal: AbortSignal.timeout(20_000) }).catch(() => null);
  if (!res) throw new RedditError("Couldn't reach Reddit.");
  if (res.status === 429 || Number(res.headers.get("x-ratelimit-remaining") ?? 99) < 2) notBefore = Date.now() + (Number(res.headers.get("x-ratelimit-reset")) || 60) * 1000;
  if (res.status === 401) token = null;
  // A community that doesn't exist sends you to the search page
  if (res.status >= 300 && res.status < 400) throw new RedditError("No community with that name.", 404);
  if (!res.ok) throw new RedditError(`Reddit answered ${res.status}.`, res.status);
  return (await res.json()) as T;
}

type Listing<T> = { data: { children: { kind: string; data: T }[] } };
export type Post = { id: string; subreddit: string; title: string; selftext: string; created_utc: number; locked: boolean; archived: boolean; removed_by_category: string | null; stickied: boolean; over_18: boolean };
type Comment = { id: string; author: string; body: string };

/** What a community is and what it allows. `missing` when it's gone, banned or private. */
export async function community(name: string): Promise<{ missing: true } | { missing: false; name: string; members: number; rules: string }> {
  try {
    const about = await get<{ kind?: string; data?: { display_name?: string; subscribers?: number; subreddit_type?: string } }>(`/r/${name}/about`);
    if (about.kind !== "t5" || !about.data?.display_name || about.data.subreddit_type === "private") return { missing: true };
    const { rules } = await get<{ rules: { short_name: string; description: string }[] }>(`/r/${name}/about/rules`);
    return { missing: false, name: about.data.display_name, members: about.data.subscribers ?? 0, rules: rules.map((r, i) => `${i + 1}. ${r.short_name}${r.description ? `: ${r.description}` : ""}`).join("\n") };
  } catch (e) {
    if (e instanceof RedditError && (e.status === 404 || e.status === 403)) return { missing: true };
    throw e;
  }
}

export const newPosts = async (name: string) => (await get<Listing<Post>>(`/r/${name}/new?limit=50`)).data.children.map((c) => c.data);

/** Threads and comments by id (100 at a time at most). */
export async function look(ids: { threads: string[]; comments: string[] }): Promise<{ posts: Post[]; comments: Comment[] }> {
  const names = [...ids.threads.map((i) => `t3_${i}`), ...ids.comments.map((i) => `t1_${i}`)].slice(0, 100);
  if (!names.length) return { posts: [], comments: [] };
  const list = (await get<Listing<Post & Comment>>(`/api/info?id=${names.join(",")}`)).data.children;
  return { posts: list.filter((c) => c.kind === "t3").map((c) => c.data), comments: list.filter((c) => c.kind === "t1").map((c) => c.data) };
}

/** Reddit is strict with accounts under 30 days or 150 karma. */
export async function account(): Promise<{ user: string; days: number; karma: number; risky: boolean }> {
  const user = env.reddit()!.user;
  const { data } = await get<{ data: { created_utc: number; total_karma?: number; link_karma: number; comment_karma: number } }>(`/user/${user}/about`);
  const days = Math.floor((Date.now() / 1000 - data.created_utc) / 86_400);
  const karma = data.total_karma ?? data.link_karma + data.comment_karma;
  return { user, days, karma, risky: days < 30 || karma < 150 };
}
