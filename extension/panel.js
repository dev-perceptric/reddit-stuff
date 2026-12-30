const main = document.getElementById("main");
const app = (op, body) => chrome.runtime.sendMessage({ to: "app", op, body });
let limit = 3;
let connecting = false; // the connect form is open: moving to another tab to copy the token must not clear it
let seen = 0; // goes up with every screen, so a slow answer never lands on a newer one
let edited = { id: "", body: "", ask: "" }; // what's typed, kept while the same thread is open

/** el("p.muted", "text") or el("button", { onclick }, "Go"). Text is always set as text, never as HTML. */
function el(spec, ...rest) {
  const [tag, ...cls] = spec.split(".");
  const node = document.createElement(tag);
  if (cls.length) node.className = cls.join(" ");
  for (const r of rest) {
    if (r == null || r === false) continue;
    if (typeof r === "object" && !(r instanceof Node)) Object.assign(node, r);
    else node.append(r);
  }
  return node;
}
const show = (...nodes) => main.replaceChildren(...nodes.filter(Boolean));
const note = (t, kind = "") => el(kind ? `p.note.${kind}` : "p.note", { role: kind === "bad" ? "alert" : "status" }, t);

/** A button that waits for its work and can't be pressed twice. */
function button(label, work, look = "") {
  const b = el(look ? `button.${look}` : "button", label);
  b.onclick = async () => {
    b.disabled = true;
    b.textContent = "Working...";
    try {
      await work();
    } finally {
      b.disabled = false;
      b.textContent = label;
    }
  };
  return b;
}

async function tab() {
  const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return t;
}
async function page(what, extra = {}) {
  const t = await tab();
  try {
    return await chrome.tabs.sendMessage(t.id, { to: "page", what, ...extra });
  } catch {
    return { error: "Reload the Reddit page, then try again." };
  }
}

async function connection(error = "") {
  connecting = true;
  const mine = ++seen;
  const saved = await chrome.storage.local.get(["app", "token"]);
  if (mine !== seen) return;
  const url = el("input", { value: saved.app ?? "http://127.0.0.1:3000", spellcheck: false });
  const token = el("input", { type: "password", value: saved.token ?? "", autocomplete: "off" });
  const say = el("div", error && note(error, "bad"));
  show(
    el("h1", "Connect the app"),
    el("label", "The app's address", url),
    el("label", "Token, from the app's Settings", token),
    el("div.row", button("Connect", async () => {
      let origin;
      try {
        const u = new URL(url.value.trim());
        const local = ["127.0.0.1", "localhost"].includes(u.hostname);
        if (u.protocol !== "https:" && !(local && u.protocol === "http:")) throw 0;
        origin = u.origin;
        if (!local && !(await chrome.permissions.request({ origins: [`${origin}/*`] }))) return say.replaceChildren(note("Chrome needs your OK to reach that address.", "bad"));
      } catch {
        return say.replaceChildren(note("Use an https address, or http://127.0.0.1:3000 on this computer.", "bad"));
      }
      await chrome.storage.local.set({ app: origin, token: token.value.trim() });
      const r = await app("status");
      if (r.error) return say.replaceChildren(note(r.error, "bad"));
      await start();
    })),
    say,
  );
}

async function start() {
  connecting = false;
  const mine = ++seen;
  const s = await app("status");
  if (mine !== seen) return;
  if (s.setup) return connection((await chrome.storage.local.get("token")).token ? s.error : "");
  if (s.error) return show(note(s.error, "bad"), button("Try again", start, "ghost"));
  limit = s.limit;
  document.getElementById("product").textContent = s.product || "reddit-stuff";
  if (!s.product) return show(el("h1", "Set up your product first"), el("p.muted", "Open the app and fill in Setup."), button("Try again", start, "ghost"));
  const t = await tab();
  if (!/^https:\/\/(www|old)\.reddit\.com\/r\/[^/]+\/comments\//.test(t?.url ?? "")) return show(el("h1", "Open a Reddit thread"), el("p.muted", "Pick one from the app's list, or any thread you find yourself."));
  const { thread, error } = await app("known", { url: t.url });
  if (mine !== seen) return;
  if (error) return show(note(error, "bad"), button("Try again", start, "ghost"));
  draw(thread);
}

const readPage = async () => {
  const mine = seen;
  const got = await page("read");
  const r = got.error ? got : await app("read", got.page);
  if (mine !== seen) return;
  if (r.error) return void main.append(note(r.error, "bad"));
  draw(r.thread, r.note);
};

function draw(t, warning = "") {
  const mine = ++seen;
  if (!t) return show(el("h1", "New thread"), el("p.muted", "Read it to see if it's worth a reply."), el("div.row", button("Read this thread", readPage)));

  const meter = el("span.blocks");
  meter.style.setProperty("--on", (t.score ?? 0) / 100);
  const top = el("div.score", el("b", t.score == null ? "–" : String(t.score)), el("div", meter, el("span.mono", `r/${t.sub}`)));
  const said = warning ? note(warning) : null;
  if (t.state === "replied") return show(top, el("h1", t.title), note("You replied in this thread.", "good"));
  if (t.state === "closed") return show(top, el("h1", t.title), note(t.why || "This thread is closed.", "bad"), button("Read it again", readPage, "ghost"));

  const head = [top, el("h1", t.title), t.reason && el("p.muted", t.reason), said, t.hold && note(t.hold)];
  if (t.readFrom === "google") return show(...head, el("p.muted", "Scored from Google's short preview. Read all of it before you reply."), el("div.row", button("Read this thread", readPage)));

  if (edited.id !== t.id) edited = { id: t.id, body: t.draft?.action === "reply" ? t.draft.body : "", ask: "" };
  const say = el("div.row");
  const box = el("textarea", { value: edited.body, oninput: () => (edited.body = box.value) });
  const ask = el("input", { value: edited.ask, placeholder: "Shorter, mention the free plan", maxLength: 500, oninput: () => (edited.ask = ask.value) });
  const write = async () => {
    const r = await app("draft", { id: t.id, ask: ask.value });
    if (mine !== seen) return;
    if (r.error) return say.replaceChildren(note(r.error, "bad"));
    edited = { id: t.id, body: r.thread.draft.body, ask: "" };
    draw(r.thread);
  };
  const copy = async () => {
    await navigator.clipboard.writeText(box.value);
    say.replaceChildren(note("Copied.", "good"));
  };
  const put = async () => {
    const c = await app("check", { id: t.id, body: box.value });
    if (mine !== seen) return;
    if (c.error || c.stop.length) return say.replaceChildren(...(c.error ? [c.error] : c.stop).map((x) => note(x, "bad")));
    const r = await page("fill", { id: t.id, body: box.value.trim() });
    if (mine !== seen) return;
    say.replaceChildren(...c.warn.map((x) => note(x)), r.error ? note(r.error, "bad") : note("It's in the comment box. Read it once more, then press Comment on Reddit.", "good"));
    say.append(button("I posted it", async () => {
      const p = await app("posted", { id: t.id, body: box.value.trim() });
      if (p.error) say.replaceChildren(note(p.error, "bad"));
      else draw(p.thread);
    }, "plain"));
  };
  const skip = button(t.state === "skipped" ? "Bring back" : "Skip", async () => draw((await app("skip", { id: t.id, on: t.state !== "skipped" })).thread), "plain");

  if (!t.draft && !edited.body) return show(...head, el("div.row", button("Draft a reply", write), skip), say);
  show(
    ...head,
    t.draft?.action === "skip" ? note(`Better not to reply: ${t.draft.reason}`) : t.draft && el("p.muted", t.draft.reason),
    el("label", "Your reply", box),
    el("div.row", button("Put in comment box", put), button("Copy", copy, "ghost"), skip),
    say,
    el("label", "Change something", ask),
    el("div.row", button("Write it again", write, "ghost"), el("span.mono", `${t.left} of ${limit} replies left today`)),
  );
}

document.getElementById("gear").onclick = () => (connecting ? start() : connection());
let last = "";
const moved = async () => {
  const url = (await tab())?.url ?? "";
  if (url === last) return;
  last = url;
  if (!connecting) start();
};
chrome.tabs.onActivated.addListener(moved);
chrome.tabs.onUpdated.addListener((_, c, t) => t.active && (c.url || c.status === "complete") && moved());
chrome.runtime.onMessage.addListener((m, from) => {
  if (from.id === chrome.runtime.id && m.to === "panel" && m.what === "changed") start();
});
tab().then((t) => {
  last = t?.url ?? "";
  start();
});
