import { AiError, INTENTS, scoreThreads, type ToScore } from "./ai";
import { getSearch, postSearches, SearchError } from "./dataforseo";
import { all, one, run, tx } from "./db";
import { env } from "./env";
import { community, look, newPosts, RedditError } from "./redditApi";
import { commentOf } from "./redditUrl";
import { worthReading } from "./rules";
import { addSpend, getMeta, setMeta, settings } from "./settings";
import { getProduct, hash, ingest, Oops, type Thread } from "./store";

// The daily job. `tick` runs every 30 seconds and does whatever is due, and all it knows is in the database, so the app
// can stop at any moment and carry on where it was. A search is paid for when it's sent: one that may have gone through
// is never sent again by itself.

export type Run = { id: number; day: string; kind: "daily" | "manual"; state: "working" | "done" | "failed"; note: string; found: number; fresh: number; started_at: number; finished_at: number | null };
type TaskRow = { id: number; run_id: number; search_id: number; remote_id: string | null; state: string; sent_at: number };

const HOUR = 3_600_000;
const GIVE_UP = 3 * HOUR;
const BATCH = 15;

/** The date here, not in London. */
export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export const lastRun = () => one<Run>("select * from runs order by id desc limit 1");
export const waitingFor = (id: number) => one<{ n: number }>("select count(*) n from tasks where run_id = ? and state in ('sending', 'waiting')", id)!.n;

function finish(id: number, state: "done" | "failed", note = "") {
  run("update runs set state = ?, note = ?, finished_at = ? where id = ? and state = 'working'", state, note, Date.now(), id);
}

/** Send every approved search to Google. */
export async function startRun(kind: "daily" | "manual"): Promise<number> {
  if (!env.dfs()) throw new Oops("Connect DataForSEO first.");
  if (!getProduct()) throw new Oops("Save the product first.");
  const { id, list } = tx(() => {
    if (one("select 1 from runs where state = 'working'")) throw new Oops("A search is already running.");
    const list = all<{ id: number; query: string }>("select id, query from searches where state = 'approved' order by id");
    if (!list.length) throw new Oops("Approve at least one search first.");
    const id = Number(run("insert into runs (day, kind, state, started_at) values (?, ?, 'working', ?)", today(), kind, Date.now()).lastInsertRowid);
    for (const s of list) run("insert into tasks (run_id, search_id, state, sent_at) values (?, ?, 'sending', ?)", id, s.id, Date.now());
    return { id, list };
  });
  try {
    const { location, language } = settings();
    const back = await postSearches(list.map((s) => ({ tag: String(s.id), query: s.query })), { location, language });
    tx(() => {
      for (const p of back) run("update tasks set state = ?, remote_id = ?, error = ? where run_id = ? and search_id = ?", p.remoteId ? "waiting" : "failed", p.remoteId ?? null, p.error ?? "", id, Number(p.tag));
      const cost = back.reduce((a, p) => a + p.cost, 0);
      if (cost) addSpend("search", cost);
    });
    if (back.every((p) => !p.remoteId)) finish(id, "failed", back.find((p) => p.account)?.error ?? back[0].error ?? "No search went through.");
  } catch (e) {
    const unsure = e instanceof SearchError && e.kind === "unsure";
    const note = `${e instanceof Error ? e.message : "Something went wrong."}${unsure ? " The searches may have been sent, so they weren't sent again. Run it by hand when you're ready." : ""}`;
    run("update tasks set state = 'failed', error = ? where run_id = ? and state = 'sending'", note, id);
    finish(id, "failed", note);
  }
  return id;
}

async function collect(r: Run) {
  // Sent, but the app stopped before the answer was saved
  run("update tasks set state = 'failed', error = 'The app stopped while sending this.' where run_id = ? and state = 'sending' and sent_at < ?", r.id, Date.now() - 2 * 60_000);
  for (const t of all<TaskRow>("select * from tasks where run_id = ? and state = 'waiting' order by id", r.id)) {
    if (Date.now() - t.sent_at > GIVE_UP) {
      run("update tasks set state = 'failed', error = 'Google took too long.' where id = ?", t.id);
      continue;
    }
    let got;
    try {
      got = await getSearch(t.remote_id!);
    } catch (e) {
      if (e instanceof SearchError && e.kind === "other") {
        run("update tasks set state = 'failed', error = ? where id = ?", e.message, t.id);
        continue;
      }
      return; // Reading is free: the next tick asks again
    }
    if (got.state === "waiting") continue;
    if (got.state === "failed") run("update tasks set state = 'failed', error = ? where id = ?", got.error, t.id);
    else
      tx(() => {
        const fresh = ingest(t.search_id, r.day, got);
        run("update tasks set state = 'done' where id = ?", t.id);
        run("update runs set found = found + ?, fresh = fresh + ? where id = ?", got.threads.length, fresh, r.id);
      });
  }
  if (waitingFor(r.id)) return;
  const bad = all<{ error: string }>("select error from tasks where run_id = ? and state = 'failed'", r.id);
  const total = one<{ n: number }>("select count(*) n from tasks where run_id = ?", r.id)!.n;
  finish(r.id, bad.length === total ? "failed" : "done", bad.length ? `${bad.length} of ${total} searches failed. ${bad[0].error}` : "");
}

const toScore = (t: Thread, rules = ""): ToScore => ({ id: t.id, subreddit: t.sub, title: t.title, text: t.read_from === "google" ? t.snippet : t.body, ...(t.read_from === "page" ? { comments: JSON.parse(t.comments) as string[] } : {}), ...(rules ? { rules } : {}) });

/** Score these threads and save it. One the AI leaves out is tried twice more, then left without a score. */
export async function score(list: Thread[]) {
  const product = getProduct();
  if (!product || !list.length) return;
  const rules = new Map(all<{ name: string; rules: string }>("select name, rules from subreddits where rules <> ''").map((s) => [s.name.toLowerCase(), s.rules]));
  const { threads } = await scoreThreads(product, list.map((t) => toScore(t, t.read_from === "google" ? "" : rules.get(t.sub.toLowerCase()))));
  const got = new Map(threads.map((t) => [t.id, t]));
  tx(() => {
    for (const t of list) {
      const s = got.get(t.id);
      if (!s || !Number.isFinite(s.score)) run("update threads set tries = tries + 1 where id = ?", t.id);
      else run("update threads set score = ?, intent = ?, reason = ?, scored_hash = ?, tries = 0 where id = ?", Math.round(Math.max(0, Math.min(100, s.score))), INTENTS.includes(s.intent) ? s.intent : "other", s.reason, hash(t.title + t.body), t.id);
    }
  });
}

async function scoreWaiting() {
  if (Number(getMeta("ai:wait")) > Date.now() || !env.claude()) return;
  for (;;) {
    const list = all<Thread>(
      "select * from threads where state = 'open' and score is null and tries < 3 and sub not in (select name from subreddits where state = 'rejected') order by first_seen limit ?", BATCH);
    if (!list.length) return setMeta("ai:error", "");
    try {
      await score(list);
    } catch (e) {
      // Not the threads' fault when Claude is unreachable, unpaid or capped: wait, and keep their tries
      if (e instanceof AiError && e.kind === "other") for (const t of list) run("update threads set tries = tries + 1 where id = ?", t.id);
      setMeta("ai:error", e instanceof Error ? e.message : String(e));
      setMeta("ai:wait", String(Date.now() + (e instanceof AiError && e.kind === "other" ? 0 : 10 * 60_000)));
      return;
    }
  }
}

/** With Reddit's API: check one community a tick, and look for fresh posts in each approved one every hour. */
async function reddit() {
  if (!env.reddit() || Number(getMeta("reddit:wait")) > Date.now()) return;
  const now = Date.now();
  try {
    const unchecked = one<{ name: string }>("select name from subreddits where state <> 'rejected' and (checked_at is null or checked_at < ?) order by checked_at limit 1", now - 7 * 24 * HOUR);
    if (unchecked) {
      const c = await community(unchecked.name);
      if (c.missing) run("update subreddits set missing = 1, checked_at = ? where name = ?", now, unchecked.name);
      else run("update subreddits set missing = 0, members = ?, rules = ?, checked_at = ? where name = ?", c.members, c.rules.slice(0, 8000), now, unchecked.name);
    }
    const due = one<{ name: string }>("select name from subreddits where state = 'approved' and missing = 0 and (fresh_at is null or fresh_at < ?) order by fresh_at limit 1", now - HOUR);
    const product = getProduct();
    if (due && product) {
      const words = [...product.keywords, ...product.competitors];
      for (const p of await newPosts(due.name)) {
        if (p.locked || p.archived || p.stickied || p.over_18 || p.removed_by_category || p.created_utc * 1000 < now - 48 * HOUR) continue;
        if (!worthReading(`${p.title}\n${p.selftext}`, words)) continue;
        run("insert into threads (id, sub, url, title, body, read_from, source, made_at, first_seen, last_seen) values (?, ?, ?, ?, ?, 'reddit', 'reddit', ?, ?, ?) on conflict (id) do nothing", p.id, p.subreddit, `https://www.reddit.com/r/${p.subreddit}/comments/${p.id}/`, p.title, p.selftext, p.created_utc * 1000, now, now);
      }
      run("update subreddits set fresh_at = ? where name = ?", now, due.name);
    }
    if (Number(getMeta("reddit:looked")) < now - 6 * HOUR) {
      setMeta("reddit:looked", String(now));
      await lookAgain();
    }
    setMeta("reddit:error", "");
  } catch (e) {
    setMeta("reddit:error", e instanceof RedditError ? e.message : "Reddit's API had a problem.");
    setMeta("reddit:wait", String(now + 10 * 60_000));
  }
}

/** Which replies were removed, and which waiting threads can't be answered any more. */
async function lookAgain() {
  const mine = all<{ id: number; url: string }>("select id, url from replies where state = 'live' and url <> '' and posted_at > ? limit 40", Date.now() - 14 * 24 * HOUR).map((r) => ({ id: r.id, comment: commentOf(r.url)?.id })).filter((r) => r.comment);
  const open = all<{ id: string }>("select id from threads where state = 'open' and score >= ? order by score desc limit 60", settings().minScore).map((t) => t.id);
  const { posts, comments } = await look({ threads: open, comments: mine.map((r) => r.comment!) });
  tx(() => {
    for (const p of posts) {
      const why = p.locked ? "The thread is locked." : p.archived ? "The thread is archived." : p.removed_by_category ? "The post was removed." : "";
      if (why) run("update threads set state = 'closed', why = ? where id = ? and state = 'open'", why, p.id);
    }
    for (const c of comments) {
      const r = mine.find((m) => m.comment === c.id);
      if (r) run("update replies set state = ?, checked_at = ? where id = ?", /^\[(removed|deleted)\]$/i.test(c.body.trim()) || c.author === "[deleted]" ? "removed" : "live", Date.now(), r.id);
    }
  });
}

/** Whether today's run should start now. One a day; a computer that was asleep catches up when it wakes. */
export function dailyDue(now = new Date()): boolean {
  if (!env.dfs() || !getProduct() || now.getHours() < settings().hour) return false;
  if (one("select 1 from runs where state = 'working' or (kind = 'daily' and day = ?)", today(now))) return false;
  return !!one("select 1 from searches where state = 'approved'");
}

const g = globalThis as { __rsTick?: Promise<void> | null; __rsTimer?: NodeJS.Timeout };

/** Do what's due. Calls that overlap share the one that's running. */
export function tick(): Promise<void> {
  return (g.__rsTick ??= (async () => {
    try {
      if (dailyDue()) await startRun("daily");
      const working = one<Run>("select * from runs where state = 'working'");
      if (working) await collect(working);
      await reddit();
      await scoreWaiting();
    } catch (e) {
      console.error("[jobs]", e instanceof Error ? e.message : e);
    } finally {
      g.__rsTick = null;
    }
  })());
}

export function startJobs() {
  if (!env.jobs() || g.__rsTimer) return;
  g.__rsTimer = setInterval(() => void tick(), 30_000);
  void tick();
}
