import { createHash } from "node:crypto";
import { suggestPlaces, writeReply, type Product } from "./ai";
import type { Found } from "./dataforseo";
import { all, one, run, tx } from "./db";
import { cleanSub, commentOf, threadOf } from "./redditUrl";
import { checkReply, DAY, pace, type Sent } from "./rules";
import { getMeta, settings } from "./settings";

export type State = "suggested" | "approved" | "rejected";
export type Sub = { name: string; state: State; source: string; reason: string; rules: string; members: number | null; missing: number; checked_at: number | null; fresh_at: number | null; seen: number };
export type Search = { id: number; query: string; state: State; reason: string; threads: number };
export type Thread = {
  id: string; sub: string; url: string; title: string; snippet: string; body: string; comments: string; state: "open" | "skipped" | "replied" | "closed"; why: string;
  score: number | null; intent: string; reason: string; read_from: "google" | "page" | "reddit"; scored_hash: string; tries: number; source: string; made_at: number | null; first_seen: number; last_seen: number;
};
export type Reply = { id: number; thread_id: string; sub: string; body: string; url: string; state: "live" | "removed"; signups: number; posted_at: number; checked_at: number | null; title: string; thread_url: string };

export const MAX_SEARCHES = 50;

/** Something the person can fix, shown as it is. */
export class Oops extends Error {}

// --- Product

export function getProduct(): Product | null {
  const p = one<Record<string, string>>("select * from product where id = 1");
  return p ? { url: p.url, name: p.name, summary: p.summary, audience: p.audience, relation: p.relation, notes: p.notes, problems: JSON.parse(p.problems), competitors: JSON.parse(p.competitors), keywords: JSON.parse(p.keywords) } : null;
}

export function saveProduct(p: Product) {
  if (!p.name.trim() || !p.summary.trim()) throw new Oops("Give the product a name and say what it does.");
  if (!p.relation.trim()) throw new Oops("Say what the product is to you, like \"I built it\". Replies need it.");
  run(
    `insert into product (id, url, name, summary, audience, problems, competitors, keywords, relation, notes, updated_at) values (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     on conflict (id) do update set url = excluded.url, name = excluded.name, summary = excluded.summary, audience = excluded.audience, problems = excluded.problems,
     competitors = excluded.competitors, keywords = excluded.keywords, relation = excluded.relation, notes = excluded.notes, updated_at = excluded.updated_at`,
    p.url, p.name.trim(), p.summary.trim(), p.audience.trim(), JSON.stringify(p.problems), JSON.stringify(p.competitors), JSON.stringify(p.keywords), p.relation.trim(), p.notes.trim(), Date.now(),
  );
}

// --- Where to look

export const subs = () => all<Sub>("select s.*, (select count(distinct h.thread_id) from hits h join threads t on t.id = h.thread_id where t.sub = s.name) seen from subreddits s order by seen desc, s.name");
export const searches = () => all<Search>("select s.id, s.query, s.state, s.reason, (select count(*) from hits h where h.search_id = s.id) threads from searches s order by s.id");

export function addSub(raw: string, state: State, source: string, reason = "") {
  const name = cleanSub(raw);
  if (!name) return false;
  return run("insert into subreddits (name, state, source, reason, created_at) values (?, ?, ?, ?, ?) on conflict (name) do nothing", name, state, source, reason, Date.now()).changes > 0;
}

const active = () => one<{ n: number }>("select count(*) n from searches where state = 'approved'")!.n;

export function addSearch(raw: string, state: State, reason = "") {
  const query = raw.trim().replace(/\s+/g, " ").slice(0, 200);
  if (!query) return false;
  if (/\b(?:site|inurl|intitle|intext|allintitle|allinurl|allintext|allinanchor|inanchor|filetype|cache|link|info|id|define):/i.test(query)) {
    if (state === "approved") throw new Oops("Leave out site: and other search operators. They cost five times as much. Add the word reddit instead.");
    return false;
  }
  if (state === "approved" && active() >= MAX_SEARCHES) throw new Oops(`Up to ${MAX_SEARCHES} searches can be on. Turn one off first.`);
  return run("insert into searches (query, state, reason, created_at) values (?, ?, ?, ?) on conflict (query) do nothing", query, state, reason, Date.now()).changes > 0;
}

export function setSub(name: string, state: State) {
  run("update subreddits set state = ? where name = ?", state, name);
}

export function setSearch(id: number, state: State) {
  if (state === "approved" && active() >= MAX_SEARCHES) throw new Oops(`Up to ${MAX_SEARCHES} searches can be on. Turn one off first.`);
  run("update searches set state = ? where id = ?", state, id);
}

export function approveAll() {
  tx(() => {
    run("update subreddits set state = 'approved' where state = 'suggested' and missing = 0");
    run("update searches set state = 'approved' where id in (select id from searches where state = 'suggested' order by id limit ?)", Math.max(0, MAX_SEARCHES - active()));
  });
}

export async function suggest(): Promise<{ subs: number; searches: number }> {
  const product = getProduct();
  if (!product) throw new Oops("Save the product first.");
  const ideas = await suggestPlaces(product, { subreddits: subs().map((s) => s.name), searches: searches().map((s) => s.query) });
  return tx(() => ({
    subs: ideas.subreddits.slice(0, 20).filter((s) => addSub(s.name, "suggested", "ai", s.why)).length,
    searches: ideas.searches.slice(0, MAX_SEARCHES).filter((s) => addSearch(s.query, "suggested", s.why)).length,
  }));
}

// --- Threads

export const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);
export const getThread = (id: string) => one<Thread>("select * from threads where id = ?", id);

/** Save what one search found. Threads in communities you said no to are left out. Gives how many are new. */
export function ingest(searchId: number, day: string, found: { threads: Found[]; subs: string[] }): number {
  const now = Date.now();
  const no = new Set(all<{ name: string }>("select name from subreddits where state = 'rejected'").map((s) => s.name.toLowerCase()));
  let fresh = 0;
  for (const s of found.subs) addSub(s, "suggested", "google", "Came up on Google");
  for (const f of found.threads) {
    if (no.has(f.ref.sub.toLowerCase())) continue;
    fresh += Number(
      run("insert into threads (id, sub, url, title, snippet, first_seen, last_seen) values (?, ?, ?, ?, ?, ?, ?) on conflict (id) do nothing", f.ref.id, f.ref.sub, f.ref.url, f.title, f.snippet, now, now).changes,
    );
    run("update threads set last_seen = ?, made_at = coalesce(made_at, ?) where id = ?", now, f.made, f.ref.id);
    run("insert into hits (thread_id, search_id, day, rank) values (?, ?, ?, ?) on conflict (thread_id, search_id) do update set day = excluded.day, rank = excluded.rank", f.ref.id, searchId, day, f.rank);
  }
  return fresh;
}

export type Page = { url: string; title: string; body: string; comments: string[]; closed: string; rules: string; made?: number | null };

/** Save what the extension read on the page. Gives the thread, and whether its words changed since it was last scored. */
export function savePage(p: Page): { thread: Thread; changed: boolean } {
  const ref = threadOf(p.url);
  if (!ref) throw new Oops("Open a Reddit thread first.");
  const now = Date.now();
  addSub(ref.sub, "suggested", "page", "You opened a thread here");
  if (p.rules.trim()) run("update subreddits set rules = ?, checked_at = ? where name = ?", p.rules.trim().slice(0, 8000), now, ref.sub);
  run(
    `insert into threads (id, sub, url, title, body, comments, read_from, source, made_at, first_seen, last_seen) values (?, ?, ?, ?, ?, ?, 'page', 'page', ?, ?, ?)
     on conflict (id) do update set title = excluded.title, body = excluded.body, comments = excluded.comments, read_from = 'page', made_at = coalesce(excluded.made_at, made_at), last_seen = excluded.last_seen`,
    ref.id, ref.sub, ref.url, p.title.trim() || "Untitled", p.body.trim(), JSON.stringify(p.comments), p.made ?? null, now, now,
  );
  if (p.closed) run("update threads set state = 'closed', why = ? where id = ? and state in ('open', 'skipped')", p.closed, ref.id);
  else run("update threads set state = 'open', why = '' where id = ? and state = 'closed'", ref.id);
  const thread = getThread(ref.id)!;
  return { thread, changed: thread.scored_hash !== hash(thread.title + thread.body) };
}

export function skip(id: string, on: boolean) {
  run(on ? "update threads set state = 'skipped' where id = ? and state = 'open'" : "update threads set state = 'open' where id = ? and state = 'skipped'", id);
}

/** The best threads to answer next: as many as today's limit leaves, each in a different community that's free. Ones over a year old only fill gaps. */
export function picks(now = Date.now()): Thread[] {
  const out: Thread[] = [];
  const day = sent();
  const list = all<Thread>(
    "select * from threads where state = 'open' and score >= ? and sub not in (select name from subreddits where state = 'rejected') order by coalesce(made_at, ?) < ?, score desc, first_seen desc",
    settings().minScore, now, now - 365 * DAY,
  );
  for (const t of list) {
    const p = pace(day, t.sub, now);
    if (!p.ok || out.some((o) => o.sub.toLowerCase() === t.sub.toLowerCase())) continue;
    if (out.push(t) >= p.left) break;
  }
  return out;
}

// --- Replies

export const sent = () => all<Sent>("select sub, posted_at postedAt from replies");
export const mayPost = (sub: string) => pace(sent(), sub, Date.now());

/** Why this thread can't be answered, or nothing when it can. */
export function blocked(t: Thread): string {
  if (t.state === "replied") return "You already replied in this thread.";
  if (t.state === "closed") return t.why || "This thread is closed.";
  if (one("select 1 from subreddits where name = ? and state = 'rejected'", t.sub)) return `You said no to r/${t.sub}.`;
  return "";
}

/** Comments in the person's own words: ones they pasted in Setup, then drafts they changed before posting. Untouched drafts would only teach the AI its own style. */
export function voice(): string[] {
  const pasted = getMeta("voice").split(/\n\s*-{3,}\s*\n/).map((s) => s.trim()).filter(Boolean);
  const squash = (s: string) => s.replace(/\s+/g, " ").trim();
  const edited = all<{ body: string; draft: string }>(
    "select r.body, (select d.body from drafts d where d.thread_id = r.thread_id and d.created_at <= r.posted_at order by d.id desc limit 1) draft from replies r where r.body <> '' and r.state = 'live' and draft is not null order by r.posted_at desc limit 30",
  ).filter((r) => squash(r.body) !== squash(r.draft));
  return [...pasted.slice(0, 8), ...edited.slice(0, 5).map((r) => r.body)].map((s) => s.slice(0, 1500));
}

export async function draft(id: string, ask = "", current = "") {
  const product = getProduct();
  const t = getThread(id);
  if (!product) throw new Oops("Save the product first.");
  if (!t) throw new Oops("That thread isn't here any more.");
  const no = blocked(t);
  if (no) throw new Oops(no);
  if (t.read_from === "google") throw new Oops("Open the thread with the extension first, so the draft can use all of it.");
  const rules = one<{ rules: string }>("select rules from subreddits where name = ?", t.sub)?.rules ?? "";
  const input = { product, thread: { subreddit: t.sub, title: t.title, text: t.body, comments: JSON.parse(t.comments) as string[] }, rules, voice: voice(), ask, current };
  let r = await writeReply(input);
  // A draft that breaks our own rules goes back once with what was wrong
  const wrong = r.action === "reply" ? checkReply(r.body, product).stop : [];
  if (wrong.length) r = await writeReply({ ...input, fix: wrong });
  run("insert into drafts (thread_id, action, body, reason, created_at) values (?, ?, ?, ?, ?)", id, r.action, r.body.trim(), r.reason, Date.now());
  return lastDraft(id)!;
}

export const lastDraft = (id: string) => one<{ id: number; action: "reply" | "skip"; body: string; reason: string; created_at: number }>("select * from drafts where thread_id = ? order by id desc limit 1", id);

/** Everything that has to be true before a reply is put in the comment box. */
export function check(id: string, body: string) {
  const t = getThread(id);
  const product = getProduct();
  if (!t || !product) throw new Oops("That thread isn't here any more.");
  const { stop, warn } = checkReply(body, product);
  const no = blocked(t);
  const p = mayPost(t.sub);
  return { stop: [...(no ? [no] : []), ...(p.ok ? [] : [p.why]), ...stop], warn };
}

/** Note a reply that is on Reddit. Safe to call twice: a thread has one reply. */
export function posted(id: string, body: string, link: string) {
  const t = getThread(id);
  if (!t) throw new Oops("That thread isn't here any more.");
  const c = link ? commentOf(link) : null;
  if (link && (!c || c.thread.id !== id)) throw new Oops("That link isn't a comment in this thread.");
  tx(() => {
    run(
      `insert into replies (thread_id, sub, body, url, posted_at) values (?, ?, ?, ?, ?)
       on conflict (thread_id) do update set url = case when excluded.url <> '' then excluded.url else url end`,
      id, t.sub, body.trim(), c?.url ?? "", Date.now(),
    );
    run("update threads set state = 'replied', why = '' where id = ?", id);
  });
}

/** Take back a reply that was noted by mistake. */
export function unpost(replyId: number) {
  tx(() => {
    run("update threads set state = 'open' where id = (select thread_id from replies where id = ?)", replyId);
    run("delete from replies where id = ?", replyId);
  });
}

export const replies = () => all<Reply>("select r.*, t.title, t.url thread_url from replies r join threads t on t.id = r.thread_id order by r.posted_at desc");
