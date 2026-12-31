import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanSub, cleanTitle, commentOf, threadOf } from "../src/lib/redditUrl";
import { readFileSync } from "node:fs";
import { checkReply, DAY, EXTENSION, pace, worthReading } from "../src/lib/rules";
import { readItems } from "../src/lib/dataforseo";

test("every address of a thread is the same thread", () => {
  for (const u of ["https://www.reddit.com/r/SaaS/comments/1AbC2d/best_crm/", "https://old.reddit.com/r/SaaS/comments/1abc2d/best_crm/?utm_source=x", "http://m.reddit.com/r/SaaS/comments/1abc2d", "https://www.reddit.com/r/SaaS/comments/1abc2d/best_crm/kx9y8z7/", "https://www.reddit.com/r/SaaS/comments/1abc2d/best_crm/?tl=es"]) assert.equal(threadOf(u)?.id, "1abc2d", u);
});

test("what isn't a thread in a community", () => {
  for (const u of ["https://www.reddit.com/r/SaaS/", "https://www.reddit.com/user/bob/comments/1abc2d/x/", "https://notreddit.com/r/SaaS/comments/1abc2d/", "https://reddit.com.evil.io/r/SaaS/comments/1abc2d/", "javascript:alert(1)", ""]) assert.equal(threadOf(u), null, u);
});

test("comment links, new and old", () => {
  assert.equal(commentOf("https://www.reddit.com/r/SaaS/comments/1abc2d/best_crm/kx9y8z7/")?.id, "kx9y8z7");
  assert.equal(commentOf("https://www.reddit.com/r/SaaS/comments/1abc2d/comment/kx9y8z7/?context=3")?.id, "kx9y8z7");
  assert.equal(commentOf("https://www.reddit.com/r/SaaS/comments/1abc2d/best_crm/"), null);
});

test("community names", () => {
  assert.equal(cleanSub("r/SaaS"), "SaaS");
  assert.equal(cleanSub("https://www.reddit.com/r/SaaS/top"), "SaaS");
  for (const bad of ["", "r/all", "two words", "a", "x".repeat(30), "a/b"]) assert.equal(cleanSub(bad), null, bad);
  assert.equal(cleanTitle("Best CRM for freelancers? : r/freelance"), "Best CRM for freelancers?");
  assert.equal(cleanTitle("Best CRM? - Reddit"), "Best CRM?");
});

test("three replies a day, one per community", () => {
  const now = 10 * DAY;
  assert.deepEqual(pace([], "a", now), { ok: true, left: 3 });
  const same = pace([{ sub: "SaaS", postedAt: now - 1000 }], "saas", now);
  assert.equal(same.ok, false);
  const three = [1, 2, 3].map((h) => ({ sub: `s${h}`, postedAt: now - h * 3_600_000 }));
  const full = pace(three, "new", now);
  assert.ok(!full.ok && full.until === now - 3 * 3_600_000 + DAY);
  assert.equal(pace(three.map((r) => ({ ...r, postedAt: r.postedAt - DAY })), "s1", now).ok, true);
});

test("replies: links and hidden ownership are stopped", () => {
  const p = { name: "Tidyflow" };
  assert.deepEqual(checkReply("Try a shared inbox and a weekly review.", p).stop, []);
  assert.equal(checkReply("Tidyflow is great for this, been using it for years.", p).stop.length, 1);
  assert.deepEqual(checkReply("I built Tidyflow for exactly this, so I'm biased.", p).stop, []);
  assert.deepEqual(checkReply("Full disclosure, Tidyflow is mine.", p).stop, []);
  for (const own of ["i build tidyflow so grain of salt", "Tidyflow is mine, does this", "I\u2019ve been building Tidyflow for a year", "i'm the dev of Tidyflow"]) assert.deepEqual(checkReply(own, p).stop, [], own);
  for (const hidden of ["a friend of mine uses Tidyflow", "Tidyflow works, I tried a few"]) assert.equal(checkReply(hidden, p).stop.length, 1, hidden);
  for (const l of ["see https://x.io/a", "go to tidyflow.com", "www.foo.bar"]) assert.match(checkReply(l, p).stop[0], /link/, l);
  assert.deepEqual(checkReply("I made cal.com, so I'm biased. It does this.", { name: "Cal.com" }).stop, []);
  assert.equal(checkReply("", p).stop.length, 1);
  assert.equal(checkReply("Works fine, e.g. with Node.js and v2.0 files. No problem.", p).stop.length, 0);
});

test("fresh posts: a question on the topic is read, the rest isn't", () => {
  assert.equal(worthReading("Looking for a CRM for my agency", ["crm"]), true);
  assert.equal(worthReading("I hate mondays, any tips?", ["crm"]), false);
  assert.equal(worthReading("We shipped our CRM today", ["crm"]), false);
  assert.equal(worthReading("best scrms?", ["crm"]), false);
});

test("Google results: forum blocks count, ads don't, duplicates keep the best rank", () => {
  const { threads, subs } = readItems([
    { type: "paid", rank_absolute: 1, url: "https://www.reddit.com/r/ads/comments/aaaaa1/x/", title: "Ad" },
    { type: "organic", rank_absolute: 5, url: "https://www.reddit.com/r/SaaS/comments/1abc2d/x/", title: "Best CRM? : r/SaaS", description: "text" },
    { type: "discussions_and_forums", rank_absolute: 2, items: [{ type: "discussions_and_forums_element", url: "https://www.reddit.com/r/SaaS/comments/1abc2d/x/?tl=fr", title: "Best CRM?" }, { type: "x", url: "https://www.quora.com/a" }] },
    { type: "organic", rank_absolute: 7, url: "https://www.reddit.com/r/freelance/", title: "Freelance" },
    { type: "people_also_ask", rank_absolute: 8, items: null },
    { type: "organic", rank_absolute: 9, url: null },
  ]);
  assert.equal(threads.length, 1);
  assert.equal(threads[0].rank, 2);
  assert.equal(threads[0].snippet, "text");
  assert.deepEqual(subs, ["SaaS", "freelance"]);
});

test("Google's dates are used when they make sense", () => {
  const at = (timestamp: string | null) => readItems([{ type: "organic", rank_absolute: 1, url: "https://www.reddit.com/r/SaaS/comments/1abc2d/x/", title: "x", timestamp }]).threads[0].made;
  assert.equal(at("2024-06-12 17:05:00 +00:00"), Date.UTC(2024, 5, 12, 17, 5));
  for (const bad of [null, "", "soon", "2999-01-01 00:00:00 +00:00"]) assert.equal(at(bad), null, String(bad));
});

test("the app knows its extension's version", () => {
  assert.equal(JSON.parse(readFileSync("extension/manifest.json", "utf8")).version, EXTENSION);
});
