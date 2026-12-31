import assert from "node:assert/strict";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

// Stand-ins for DataForSEO and Claude, speaking the same shapes, so no test spends money.
process.env.DATA_DIR = ":memory:";
process.env.ANTHROPIC_API_KEY = "test";
process.env.DATAFORSEO_LOGIN = "a";
process.env.DATAFORSEO_PASSWORD = "b";
for (const k of ["REDDIT_CLIENT_ID", "HTTPS_PROXY", "HTTP_PROXY"]) delete process.env[k];

type Json = Record<string, unknown>;
let sent: { keyword: string; tag: string; resolve_poisoned_results: boolean }[] = [];
let post: (tasks: typeof sent) => { http?: number; body: Json } | "drop";
let result: (id: string) => Json;
let claude: (asked: Json) => { http?: number; stop?: string; text: string };
let asked: Json[] = [];

const read = async (req: IncomingMessage) => {
  let s = "";
  for await (const c of req) s += c;
  return s ? JSON.parse(s) : null;
};
const okPost = (tasks: typeof sent) => ({ body: { status_code: 20000, status_message: "Ok.", tasks: tasks.map((t) => ({ id: `task-${t.tag}`, status_code: 20100, status_message: "Task Created.", cost: 0.0006, data: { tag: t.tag } })) } });
const items = (...urls: string[]) => ({ status_code: 20000, result: [{ items: urls.map((url, i) => ({ type: "organic", rank_absolute: i + 1, url, title: `Thread ${i + 1} : r/SaaS`, description: "words" })) }] });
const scoreAll = (body: Json, score = 88) => {
  const { threads } = JSON.parse(((body.messages as Json[])[0] as { content: string }).content) as { threads: { id: string }[] };
  return JSON.stringify({ threads: threads.map((t) => ({ id: t.id, score, intent: "wants_tool", reason: "Asks for this." })) });
};

const server = createServer(async (req, res) => {
  const body = await read(req);
  const json = (status: number, b: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(b));
  if (req.url!.endsWith("/task_post")) {
    sent.push(...body);
    const r = post(body);
    if (r === "drop") return req.socket.destroy();
    return json(r.http ?? 200, r.body);
  }
  if (req.url!.includes("/task_get/")) return json(200, { status_code: 20000, status_message: "Ok.", tasks: [{ status_message: "", ...result(req.url!.split("/").pop()!) }] });
  asked.push(body);
  const r = claude(body);
  if (r.http) return json(r.http, { type: "error", error: { type: "api_error", message: r.text } });
  json(200, { id: "m", type: "message", role: "assistant", model: "test", content: [{ type: "text", text: r.text }], stop_reason: r.stop ?? "end_turn", stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 100 } });
});

let m: { db: typeof import("../src/lib/db"); jobs: typeof import("../src/lib/jobs"); store: typeof import("../src/lib/store"); set: typeof import("../src/lib/settings") };
const product = { url: "https://t.co", name: "Tidyflow", summary: "A CRM.", audience: "Freelancers", problems: ["x"], competitors: ["HubSpot"], keywords: ["crm"], relation: "I built it", notes: "" };
const T = (id: string, sub = "SaaS") => `https://www.reddit.com/r/${sub}/comments/${id}/x/`;

before(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.DATAFORSEO_URL = url;
  process.env.ANTHROPIC_BASE_URL = url;
  m = { db: await import("../src/lib/db"), jobs: await import("../src/lib/jobs"), store: await import("../src/lib/store"), set: await import("../src/lib/settings") };
});
after(() => void server.close());
beforeEach(() => {
  for (const t of ["replies", "drafts", "hits", "tasks", "runs", "threads", "searches", "subreddits", "product", "spend", "meta"]) m.db.run(`delete from ${t}`);
  sent = [];
  asked = [];
  post = okPost;
  result = () => items(T("aaaaa1"));
  claude = (b) => ({ text: scoreAll(b) });
  m.store.saveProduct(product);
  m.store.addSearch("best crm reddit", "approved");
  m.set.saveSettings({ ...m.set.DEFAULTS, hour: 0 });
});
const threads = () => m.db.all<{ id: string; score: number | null; tries: number; state: string }>("select id, score, tries, state from threads order by id");

test("a daily run: sends once, waits, collects, scores, and doesn't run again that day", async () => {
  let ready = false;
  result = () => (ready ? items(T("aaaaa1"), T("aaaaa1"), T("bbbbb2", "freelance"), "https://example.com") : { status_code: 40602 });
  await m.jobs.tick();
  assert.equal(m.jobs.lastRun()!.state, "working");
  ready = true;
  await m.jobs.tick();
  await m.jobs.tick();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].resolve_poisoned_results, false);
  assert.equal(m.jobs.lastRun()!.state, "done");
  assert.deepEqual(threads().map((t) => t.score), [88, 88]);
  assert.ok(Math.abs(m.set.spent("search") - 0.0006) < 1e-9);
  assert.ok(m.set.spent("ai") > 0);
});

test("a lost answer is never paid for twice", async () => {
  post = () => "drop";
  await m.jobs.tick();
  await m.jobs.tick();
  assert.equal(sent.length, 1);
  assert.equal(m.jobs.lastRun()!.state, "failed");
  assert.match(m.jobs.lastRun()!.note, /weren't sent again/);
});

test("no money at DataForSEO is said plainly", async () => {
  post = () => ({ body: { status_code: 40210, status_message: "Insufficient Funds." } });
  await m.jobs.tick();
  assert.match(m.jobs.lastRun()!.note, /balance is too low/);
});

test("some searches fail, the rest still count", async () => {
  m.store.addSearch("hubspot alternative reddit", "approved");
  result = (id) => (id.endsWith(String(m.store.searches()[0].id)) ? { status_code: 40102 } : { status_code: 50000, status_message: "Internal Error." });
  await m.jobs.tick();
  const r = m.jobs.lastRun()!;
  assert.equal(r.state, "done");
  assert.match(r.note, /1 of 2 searches failed/);
});

test("a search that never comes back ends the run", async () => {
  result = () => ({ status_code: 40601 });
  await m.jobs.tick();
  m.db.run("update tasks set sent_at = 0");
  await m.jobs.tick();
  assert.equal(m.jobs.lastRun()!.state, "failed");
});

test("two runs can't overlap", async () => {
  result = () => ({ status_code: 40602 });
  await m.jobs.startRun("manual");
  await assert.rejects(m.jobs.startRun("manual"), /already running/);
});

test("communities you said no to are left out", async () => {
  m.store.addSub("SaaS", "rejected", "you");
  await m.jobs.tick();
  assert.equal(threads().length, 0);
  assert.equal(asked.length, 0);
});

test("Claude down: threads keep their tries and are scored later", async () => {
  claude = () => ({ http: 401, text: "bad key" });
  await m.jobs.tick();
  assert.deepEqual([threads()[0].score, threads()[0].tries], [null, 0]);
  assert.match(m.set.getMeta("ai:error"), /API key/);
  const n = asked.length;
  await m.jobs.tick();
  assert.equal(asked.length, n, "waits before trying again");
  m.set.setMeta("ai:wait", "0");
  claude = (b) => ({ text: scoreAll(b, 140) });
  await m.jobs.tick();
  assert.equal(threads()[0].score, 100);
});

test("a thread the AI leaves out is given up on after three tries", async () => {
  claude = () => ({ text: JSON.stringify({ threads: [{ id: "other", score: 99, intent: "wants_tool", reason: "" }] }) });
  await m.jobs.tick();
  assert.deepEqual([threads()[0].score, threads()[0].tries, asked.length], [null, 3, 3]);
});

test("the AI limit stops new requests", async () => {
  m.set.addSpend("ai", 3);
  await m.jobs.tick();
  assert.equal(asked.length, 0);
  assert.match(m.set.getMeta("ai:error"), /limit/);
});

const page = { url: T("aaaaa1"), title: "Best CRM?", body: "Need one.", comments: [], closed: "", rules: "" };

test("drafts: need the whole thread, and one that breaks the rules goes back once", async () => {
  await m.jobs.tick();
  await assert.rejects(m.store.draft("aaaaa1"), /Open the thread/);
  m.store.savePage(page);
  let n = 0;
  claude = () => ({ text: JSON.stringify({ action: "reply", reason: "", body: n++ ? "I built Tidyflow for this." : "Use Tidyflow at tidyflow.com" }) });
  const d = await m.store.draft("aaaaa1");
  assert.equal(n, 2);
  assert.equal(d.body, "I built Tidyflow for this.");
});

test("one reply per thread, and the pace is kept", async () => {
  m.store.savePage(page);
  assert.deepEqual(m.store.check("aaaaa1", "Use a sheet.").stop, []);
  m.store.posted("aaaaa1", "Use a sheet.", "");
  m.store.posted("aaaaa1", "Use a sheet.", `${T("aaaaa1")}kkkkk1/`);
  assert.equal(m.store.replies().length, 1);
  assert.match(m.store.replies()[0].url, /comment\/kkkkk1/);
  assert.match(m.store.check("aaaaa1", "Again").stop[0], /already replied/);
  m.store.savePage({ ...page, url: T("ccccc3") });
  assert.match(m.store.check("ccccc3", "Hi").stop[0], /last 24 hours/);
  assert.throws(() => m.store.posted("ccccc3", "x", `${T("aaaaa1")}kkkkk1/`), /isn't a comment/);
});

test("drafts learn from the person's own words, not from untouched drafts", async () => {
  m.set.setMeta("voice", "first one\n---\nsecond one");
  claude = () => ({ text: JSON.stringify({ action: "reply", reason: "", body: "Use a sheet." }) });
  for (const [id, said] of [["aaaaa1", "Use a sheet."], ["bbbbb2", "honestly just a sheet"]]) {
    m.store.savePage({ ...page, url: T(id) });
    await m.store.draft(id);
    m.store.posted(id, said, "");
  }
  assert.deepEqual(m.store.voice(), ["first one", "second one", "honestly just a sheet"]);
  m.store.savePage({ ...page, url: T("ccccc3") });
  await m.store.draft("ccccc3");
  assert.deepEqual(JSON.parse(((asked.at(-1)!.messages as Json[])[0] as { content: string }).content).voice, ["first one", "second one", "honestly just a sheet"]);
});

test("a locked thread closes, and opens again if it's unlocked", () => {
  assert.equal(m.store.savePage({ ...page, closed: "The thread is locked." }).thread.state, "closed");
  assert.match(m.store.check("aaaaa1", "Hi").stop[0], /locked/);
  assert.equal(m.store.savePage(page).thread.state, "open");
});

test("search operators are refused, and 50 is the most", () => {
  assert.throws(() => m.store.addSearch("site:reddit.com crm", "approved"), /five times/);
  for (let i = 0; i < 49; i++) m.store.addSearch(`q${i} reddit`, "approved");
  assert.throws(() => m.store.addSearch("one more reddit", "approved"), /Up to 50/);
});

test("today's picks: one per community, only free ones, old threads last", () => {
  const add = (id: string, sub: string, score: number, years = 0) => {
    m.store.savePage({ ...page, url: T(id, sub), made: Date.now() - years * 366 * 86_400_000 - 1000 });
    m.db.run("update threads set score = ? where id = ?", score, id);
  };
  add("aaaaa1", "one", 95);
  add("aaaaa2", "one", 94);
  add("bbbbb1", "two", 99, 2);
  add("ccccc1", "three", 80);
  add("ddddd1", "four", 75);
  add("eeeee1", "five", 40);
  const ids = () => m.store.picks().map((t) => t.id);
  assert.deepEqual(ids(), ["aaaaa1", "ccccc1", "ddddd1"]);
  m.store.posted("aaaaa1", "x", "");
  assert.deepEqual(ids(), ["ccccc1", "ddddd1"], "two left, and none in the community just answered");
  m.store.posted("ddddd1", "x", "");
  m.store.posted("ccccc1", "x", "");
  assert.deepEqual(ids(), []);
});

test("writing it again sends the draft on screen, with its edits", async () => {
  m.store.savePage(page);
  claude = () => ({ text: JSON.stringify({ action: "reply", reason: "", body: "Shorter." }) });
  await m.store.draft("aaaaa1", "shorter", "my edited words");
  const sentTo = JSON.parse(((asked.at(-1)!.messages as Json[])[0] as { content: string }).content);
  assert.deepEqual([sentTo.ask, sentTo.current], ["shorter", "my edited words"]);
});
