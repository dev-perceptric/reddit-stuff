// The side panel. One thread at a time goes through four steps: read, draft, fill in, comment. What's typed and what's
// being written are kept by thread, so switching tabs loses nothing and never starts the same work twice.
const main = document.getElementById("main");
const THREAD = /^https:\/\/(?:www|old)\.reddit\.com\/r\/[^/]+\/comments\/([a-z0-9]+)/i;
const idOf = (url) => THREAD.exec(url ?? "")?.[1].toLowerCase() ?? "";

let app = { limit: 3, minScore: 70, next: [] };
let connecting = false; // the connect form is open: moving to another tab to copy the token must not clear it
let screen = 0; // goes up with every load, so a slow answer never lands on a newer one
let here = ""; // the thread on screen
let timer = 0;
const work = new Map(); // thread id -> what's running for it
const failed = new Map(); // thread id -> what went wrong last, and how to try it again
const filled = new Set(); // threads whose reply is in Reddit's box

// --- Small parts

/** el("p.muted", "text") or el("button", { onclick }, "Go"). Text is always set as text, never as HTML. */
function el(spec, ...rest) {
  const [tag, ...cls] = spec.split(".");
  const node = document.createElement(tag);
  if (cls.length) node.className = cls.join(" ");
  for (const r of rest) {
    if (r == null || r === false || r === "") continue;
    if (typeof r === "object" && !(r instanceof Node)) Object.assign(node, r);
    else node.append(r);
  }
  return node;
}
const show = (...nodes) => main.replaceChildren(...nodes.filter(Boolean));
const loader = () => el("span.loader", { ariaHidden: "true" }, el("i"), el("i"), el("i"), el("i"));
const note = (text, kind = "", ...more) => el(kind ? `div.note.${kind}` : "div.note", { role: kind === "bad" ? "alert" : "status" }, el("p", text), ...more);

/** A button that can't be pressed twice, and keeps its size while it works. */
function button(label, act, look = "") {
  const b = el(look ? `button.${look}` : "button", { type: "button" }, label);
  b.onclick = async () => {
    b.disabled = true;
    b.classList.add("busy");
    const l = loader();
    b.append(l);
    try {
      await act();
    } finally {
      l.remove();
      b.classList.remove("busy");
      b.disabled = false;
    }
  };
  return b;
}

/** An error with the way out of it. */
function trouble(r, again) {
  const more =
    r.fix === "offline" ? [el("p", "Start it in its folder with ", el("code", "npm start"), ". This panel carries on by itself.")]
    : r.fix === "settings" ? [link("Open Settings", "/settings"), again && button("Try again", again, "ghost.small")]
    : r.fix === "setup" ? [button("Connection", () => connection(), "ghost.small")]
    : r.reload ? [button("Reload the page", reload, "ghost.small")]
    : [again && button("Try again", again, "ghost.small")];
  const [first] = more;
  return note(r.error, "bad", first?.tagName === "P" ? first : first && el("div.row", ...more));
}
const link = (label, path) => el("a.button.ghost.small", { href: `${app.origin}${path}`, target: "_blank" }, label);

function ago(at) {
  const days = Math.floor((Date.now() - at) / 86_400_000);
  if (days < 1) return "today";
  if (days < 7) return `${days}d ago`;
  return new Date(at).toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" });
}

// --- The Reddit tab

const tab = async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
const reload = async () => void chrome.tabs.reload((await tab()).id);

/** Ask the page. A tab that was open before the extension was added gets the script first. */
async function page(tabId, what, extra = {}) {
  const ask = () => chrome.tabs.sendMessage(tabId, { to: "page", what, ...extra });
  try {
    return await ask();
  } catch {
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: ["reddit.js"] });
      return await ask();
    } catch {
      return { error: "This Reddit page needs a reload first.", reload: true };
    }
  }
}

// --- What's typed, kept while Chrome is open

const saved = async (id) => (await chrome.storage.session.get(`d:${id}`))[`d:${id}`];
const keep = (id, text) => chrome.storage.session.set({ [`d:${id}`]: text });

// --- Screens

async function connection(error = "") {
  connecting = true;
  clearTimeout(timer);
  const mine = ++screen;
  const was = await chrome.storage.local.get(["app", "token"]);
  if (mine !== screen) return;
  const url = el("input", { value: was.app ?? "http://127.0.0.1:3000", spellcheck: false });
  const token = el("input", { type: "password", value: was.token ?? "", autocomplete: "off" });
  const say = el("div", error && note(error, "bad"));
  const connect = button("Connect", async () => {
    const bad = (t) => say.replaceChildren(note(t, "bad"));
    let u;
    try {
      u = new URL(url.value.trim());
    } catch {
      return bad("That isn't an address. On this computer it's http://127.0.0.1:3000.");
    }
    const local = ["127.0.0.1", "localhost"].includes(u.hostname);
    if (u.protocol !== "https:" && !(local && u.protocol === "http:")) return bad("Use an https address, or http://127.0.0.1:3000 on this computer.");
    if (!token.value.trim()) return bad("Paste the token too.");
    if (!local && !(await chrome.permissions.request({ origins: [`${u.origin}/*`] }))) return bad("Chrome needs your OK to reach that address.");
    await chrome.storage.local.set({ app: u.origin, token: token.value.trim() });
    const r = await callApp("status");
    if (r.error) return bad(r.fix === "offline" ? "Nothing is running at that address. Start the app with npm start." : r.error);
    await start();
  }, "wide");
  const enter = (e) => e.key === "Enter" && connect.click();
  url.onkeydown = token.onkeydown = enter;
  show(
    el("h1", "Connect the app"),
    el("p.muted", "The token is in the app, under Settings, Chrome extension."),
    el("label", "Token", token),
    el("label", "The app's address", url),
    connect,
    say,
  );
  token.focus();
}

/** Look at the open tab and show what fits it. */
async function start() {
  connecting = false;
  clearTimeout(timer);
  const mine = ++screen;
  await chrome.runtime.sendMessage({ to: "flush" }).catch(() => {});
  const s = await callApp("status");
  if (mine !== screen) return;
  if (s.fix === "setup") return connection((await chrome.storage.local.get("token")).token ? s.error : "");
  if (s.error) {
    // The app is off: look again until it's back
    here = "";
    show(trouble(s, start));
    if (s.fix === "offline") timer = setTimeout(start, 3000);
    return;
  }
  for (const [id, f] of failed) if (f.r.fix === "offline") failed.delete(id); // it answers again
  app = { ...s, origin: (await chrome.storage.local.get("app")).app };
  document.getElementById("product").textContent = s.product || "reddit-stuff";
  if (!s.product) return show(el("h1", "Set up your product first"), el("p.muted", "It only takes a link."), el("div.row", link("Open Setup", "/setup"), button("I did", start, "plain")));

  const t = await tab();
  if (mine !== screen) return;
  here = idOf(t?.url);
  if (!here) return home();
  const r = await callApp("known", { url: t.url });
  if (mine !== screen) return;
  if (r.error) return show(trouble(r, start));
  await draw(here, r.thread);
}

/** Not on a thread: the ones to answer next. */
function home() {
  const newer = app.version !== chrome.runtime.getManifest().version && note("This extension is out of date. Open chrome://extensions and press the reload arrow on it.");
  if (!app.next.length) return show(newer, el("h1", "Nothing to answer right now"), el("p.muted", "New threads come with the next search. You can also open any Reddit thread yourself."), el("div.row", link("Open the app", "/")));
  show(newer, el("h1", "Best for today"), next());
}

const next = () =>
  el("ul.list", ...app.next.map((n) =>
    el("li", el("button", { type: "button", title: n.title, onclick: async () => void chrome.tabs.update((await tab()).id, { url: n.url }) }, el("b", String(n.score)), el("span", el("span.title", n.title), el("span.mono", `r/${n.sub}`)))),
  ));

const STEPS = ["Read", "Draft", "Fill in", "Comment"];
const rail = (at) => el("ol.rail", ...STEPS.map((s, i) => el(i < at ? "li.done" : i === at ? "li.now" : "li", i === at ? { ariaCurrent: "step" } : null, s)));

function about(t) {
  const meter = el("span.blocks");
  meter.style.setProperty("--on", (t.score ?? 0) / 100);
  return el(
    "div.group",
    el("h1", t.title),
    t.score == null ? el("span.mono", `r/${t.sub}`) : el("div.score", el("b", String(t.score)), el("div", meter, el("span.mono", `r/${t.sub}${t.made ? `, ${ago(t.made)}` : ""}`))),
    t.state === "open" && t.reason && el("p.muted", t.reason),
  );
}

async function draw(id, t) {
  if (id !== here) return;
  if (work.has(id)) return working(id, t);
  const oops = failed.get(id);
  const bad = oops && trouble(oops.r, oops.again);

  if (t?.state === "replied") {
    return show(rail(4), about(t), note("Your reply is up.", "good"), app.next.length ? el("div.group", el("h2", "Next up"), next()) : el("p.muted", `That's it for today. ${app.limit} replies a day keeps your account safe.`));
  }
  if (t?.state === "closed") return show(about(t), note(t.why || "This thread is closed.", "bad"), el("div.row", button("Check again", () => go(id, { stop: true }), "ghost")), bad);
  if (!t || t.readFrom === "google") {
    return show(
      rail(0),
      t ? about(t) : el("div.group", el("h1", "A new thread"), el("p.muted", "It isn't on your list yet, but you can still answer it.")),
      t?.hold && note(t.hold),
      bad,
      button("Draft a reply", () => go(id), "wide"),
      t?.state === "skipped" ? el("p.muted", "You skipped this one.") : null,
    );
  }

  const text = (await saved(id)) ?? { body: t.draft?.action === "reply" ? t.draft.body : "", ask: "" };
  if (id !== here || work.has(id)) return;
  const flip = async (on) => {
    const r = await callApp("skip", { id, on });
    if (r.error) failed.set(id, { r, again: () => flip(on) });
    else failed.delete(id);
    await draw(id, r.thread ?? t);
  };
  const skip = t.state === "skipped" ? button("Bring back", () => flip(false), "plain") : button("Skip", () => flip(true), "plain");
  const against = t.draft?.action === "skip" && note(`Better not to reply: ${t.draft.reason}`);

  if (!text.body && !t.draft) {
    const low = t.score != null && t.score < app.minScore;
    return show(rail(1), about(t), t.hold && note(t.hold), low && note("Not a great fit. You may want to save your reply for a better thread."), bad, button(low ? "Draft anyway" : "Draft a reply", () => go(id, { force: true }), "wide"), el("div.row", skip));
  }
  if (filled.has(id)) return waiting(id, t);
  editor(id, t, text, skip, against, bad);
}

function editor(id, t, text, skip, against, bad) {
  const say = el("div.group", { ariaLive: "polite" });
  const box = el("textarea", { value: text.body, placeholder: "Write your own reply, or have it written again below", spellcheck: true });
  const count = el("span.mono");
  let checks = 0;
  const check = async () => {
    const n = ++checks;
    const words = box.value.trim().split(/\s+/).filter(Boolean).length;
    count.textContent = `${words} ${words === 1 ? "word" : "words"}`;
    if (!words) return say.replaceChildren();
    const c = await callApp("check", { id, body: box.value });
    if (n !== checks || c.error) return;
    say.replaceChildren(...c.stop.map((x) => note(x, "bad")), ...c.warn.map((x) => note(x)));
  };
  let soon;
  box.oninput = () => {
    text.body = box.value;
    keep(id, text);
    clearTimeout(soon);
    soon = setTimeout(check, 400);
  };
  const ask = el("input", { value: text.ask ?? "", placeholder: "Mention the free plan", maxLength: 500 });
  ask.oninput = () => {
    text.ask = ask.value;
    keep(id, text);
  };
  const again = (words) => go(id, { force: true, ask: words, current: box.value });
  ask.onkeydown = (e) => e.key === "Enter" && !e.isComposing && ask.value.trim() && again(ask.value);

  const put = async () => {
    clearTimeout(soon);
    const n = ++checks;
    const c = await callApp("check", { id, body: box.value });
    if (n !== checks) return;
    if (c.error) return say.replaceChildren(trouble(c, put));
    if (c.stop.length) return say.replaceChildren(...c.stop.map((x) => note(x, "bad")));
    const at = await tab();
    if (idOf(at?.url) !== id) return;
    const r = await page(at.id, "fill", { id, body: box.value.trim() });
    if (r.error) return say.replaceChildren(trouble(r, r.copy ? null : put));
    filled.add(id);
    await draw(id, t);
  };
  const copy = async () => {
    await navigator.clipboard.writeText(box.value);
    say.replaceChildren(note("Copied. Paste it on Reddit, then press the button below once it's up.", "good", button("I posted it", () => posted(id, t), "ghost.small")));
  };

  show(
    rail(2),
    about(t),
    t.hold && note(t.hold),
    against,
    bad,
    el("label", "Your reply", box),
    say,
    button("Put in comment box", put, "wide"),
    el("div.row", button("Copy", copy, "plain"), skip, el("span.end", count)),
    el(
      "div.group",
      el("h2", "Not quite right?"),
      el("div.row", ...["Shorter", "Blunter", "More casual", "Leave my product out"].map((x) => button(x, () => again(x), "ghost.small"))),
      el("label", "Or say what to change", ask),
      el(
        "div.row",
        button("Write it again", () => again(ask.value), "ghost.small"),
        text.before != null && button("Go back to the last one", async () => {
          await keep(id, { ...text, body: text.before, before: text.body });
          await draw(id, t);
        }, "plain"),
      ),
    ),
    el("span.mono", `${t.left} of ${app.limit} replies left today`),
  );
  check();
}

/** It's in Reddit's box. The page watches for the comment and says when it's up. */
function waiting(id, t) {
  const back = () => {
    filled.delete(id);
    return draw(id, t);
  };
  show(
    rail(3),
    about(t),
    el("div.work", el("div.row", loader(), el("p", "Your reply is in the comment box. Read it once more, then press Comment on Reddit.")), el("p.muted", "This notices by itself when it's up.")),
    el("div.row", button("Edit it here", back, "ghost"), button("I posted it", () => posted(id, t), "plain")),
    failed.has(id) && trouble(failed.get(id).r, failed.get(id).again),
  );
}

async function posted(id, t) {
  const r = await callApp("posted", { id, body: (await saved(id))?.body ?? t.draft?.body ?? "" });
  if (r.error) failed.set(id, { r, again: () => posted(id, t) });
  else {
    failed.delete(id);
    app.next = r.next;
  }
  await draw(id, r.thread ?? t);
}

// --- Reading and drafting

function working(id, t) {
  const w = work.get(id);
  const slow = el("p.muted");
  if (Date.now() - w.at > 20_000) slow.textContent = "Still going. Long threads take longer.";
  show(
    rail(w.step),
    t && about(t),
    el("div.work", { role: "status" }, el("div.row", loader(), el("p", w.step ? "Writing your reply" : "Reading the thread")), el("div.bones", ...[94, 100, 62].map((x) => Object.assign(el("i"), { style: `width:${x}%` }))), slow),
    el("div.row", button("Stop", () => w.stop.abort(), "plain")),
  );
}

/**
 * Read the thread if that's not done, then draft. A thread that turns out to be a poor fit stops after the reading, so
 * nobody pays for a draft they don't want. `force` drafts anyway, `stop` only reads.
 */
function go(id, { force, stop, ask = "", current = "" } = {}) {
  if (work.has(id)) return;
  const w = { step: force ? 1 : 0, at: Date.now(), stop: new AbortController() };
  work.set(id, w);
  failed.delete(id);
  filled.delete(id);
  run(id, w, { force, stop, ask, current });
}

async function run(id, w, { force, stop, ask, current }) {
  let t = null;
  const slow = setTimeout(() => draw(id, t), 20_100);
  const opts = { signal: w.stop.signal, ms: 300_000 };
  const done = async (r) => {
    clearTimeout(slow);
    work.delete(id);
    if (r?.error && !r.stopped) failed.set(id, { r, again: () => go(id, { force, stop, ask, current }) });
    // After an error the last known state is shown, which the app has
    if (!t && id === here) t = (await callApp("known", { url: (await tab())?.url ?? "" })).thread ?? null;
    if (r?.fix === "offline" && id === here) return start();
    await draw(id, t);
  };
  try {
    const at = await tab();
    if (idOf(at?.url) !== id) return void (await done());
    const know = await callApp("known", { url: at.url });
    if (know.error) return void (await done(know));
    t = know.thread;
    await draw(id, t);
    if (!force) {
      const got = await page(at.id, "read");
      if (got.error) return void (await done(got));
      const r = await callApp("read", got.page, opts);
      if (r.error) return void (await done(r));
      t = r.thread;
      if (r.note) return void (await done({ error: r.note, fix: r.fix }));
      if (stop || t.state === "closed" || t.state === "replied" || (t.score != null && t.score < app.minScore)) return void (await done());
      w.step = 1;
      await draw(id, t);
    }
    const r = await callApp("draft", { id, ask, current }, opts);
    if (r.error) return void (await done(r));
    t = r.thread;
    if (t.draft.action === "reply") await keep(id, { body: t.draft.body, ask: "", ...(current.trim() ? { before: current } : {}) });
    await done();
  } catch (e) {
    console.error(e);
    await done({ error: "Something went wrong here.", fix: "retry" });
  }
}

// --- Following the browser

document.getElementById("gear").onclick = () => (connecting ? start() : connection());
let last = null;
async function moved(force) {
  const t = await tab();
  const now = `${t?.id} ${idOf(t?.url) || t?.url}`;
  if (now === last && !force) return;
  last = now;
  if (!connecting) start();
}
chrome.tabs.onActivated.addListener(() => moved());
chrome.tabs.onUpdated.addListener((_, c, t) => {
  if (!t.active) return;
  // A reloaded page has an empty comment box again
  if (c.status === "loading") filled.delete(idOf(t.url));
  if (c.url || c.status === "complete") moved();
});
chrome.runtime.onMessage.addListener((m, from) => {
  if (from.id !== chrome.runtime.id || m.to !== "panel" || m.what !== "posted") return;
  failed.delete(m.id);
  if (!connecting) start();
});
moved(true);
