// Runs on Reddit pages. It reads the thread that's open when the panel asks, and puts a reply in the comment box.
// It never presses Reddit's Comment button. Every selector for Reddit's pages is in this file.
(() => {
  // The panel adds this script to tabs that were open before the extension. Once is enough, unless the extension was reloaded.
  if (globalThis.redditStuffAlive?.()) return;
  globalThis.redditStuffAlive = () => !!chrome.runtime?.id;

  const old = location.hostname === "old.reddit.com";
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const text = (el) => (el?.innerText ?? "").replace(/\u00a0/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  const cut = (s, n) => (s.length > n ? `${s.slice(0, n)} [cut]` : s);
  const threadId = () => /^\/r\/[^/]+\/comments\/([a-z0-9]+)/i.exec(location.pathname)?.[1].toLowerCase() ?? null;

  /** Like querySelector, but also looks inside open shadow roots. */
  function deep(sel, root = document) {
    const hit = root.querySelector(sel);
    if (hit) return hit;
    for (const el of root.querySelectorAll("*")) {
      const inside = el.shadowRoot && deep(sel, el.shadowRoot);
      if (inside) return inside;
    }
    return null;
  }

  const comments = () =>
    old
      ? [...document.querySelectorAll(".commentarea .comment")].map((el) => ({ id: el.dataset.fullname?.replace("t1_", ""), top: !el.parentElement.closest(".comment"), author: el.dataset.author ?? "", text: text(el.querySelector(":scope > .entry .usertext-body")) }))
      : [...document.querySelectorAll("shreddit-comment")].map((el) => ({ id: el.getAttribute("thingid")?.replace("t1_", ""), top: el.getAttribute("depth") === "0", author: el.getAttribute("author") ?? "", text: text(el.querySelector(':scope > [slot="comment"]')) }));

  function closed(post) {
    const flag = (n) => post.hasAttribute(n) && post.getAttribute(n) !== "false";
    const says = old ? text(document.querySelector(".commentarea .infobar, .locked-infobar, .archived-infobar")) : text(document.querySelector("shreddit-comments-page-ad, [slot='post-archived-banner'], [slot='post-locked-banner'], #locked-banner, #archived-banner"));
    if (flag("archived") || flag("is-archived") || (old && post.classList.contains("archived")) || /archived/i.test(says)) return "The thread is archived.";
    if (flag("locked") || flag("is-locked") || (old && post.classList.contains("locked")) || /locked/i.test(says)) return "The thread is locked.";
    return "";
  }

  function rules() {
    if (old) return "";
    const box = [...document.querySelectorAll("aside, #right-sidebar-container, [id^='subreddit-right-rail']")].find((el) => /\brules\b/i.test(el.innerText ?? ""));
    const t = text(box);
    const at = t.search(/^.*\brules\b.*$/im);
    return at < 0 ? "" : cut(t.slice(at), 6000);
  }

  /** This thread's own post. Moving between threads can leave the last one on the page for a moment. */
  function findPost(id) {
    if (old) return document.querySelector(`.thing.link[data-fullname="t3_${id}"]`);
    return [...document.querySelectorAll("shreddit-post")].find((p) => p.id === `t3_${id}` || p.getAttribute("permalink")?.toLowerCase().includes(`/comments/${id}/`));
  }

  function madeAt(post) {
    const at = Date.parse(old ? post.querySelector("time")?.dateTime : post.getAttribute("created-timestamp"));
    return at > 0 && at <= Date.now() ? at : null;
  }

  async function read() {
    const id = threadId();
    if (!id) return { error: "Open a Reddit thread first." };
    for (let i = 0; i < 50 && !findPost(id) && threadId() === id; i++) await wait(100);
    const post = findPost(id);
    const title = old ? text(post?.querySelector("a.title")) : (post?.getAttribute("post-title") ?? text(post?.querySelector('[slot="title"]')));
    if (!post || !title) return { error: "Couldn't read this page. Reload it and try again.", reload: true };
    const body = old ? text(post.querySelector(".usertext-body")) : text(post.querySelector('[slot="text-body"]'));
    if (/^\[(removed|deleted)\]$/i.test(body)) return { page: { url: location.href, title: cut(title, 380), body: "", comments: [], closed: "The post was removed.", rules: "" } };
    return { page: { url: location.href, title: cut(title, 380), body: cut(body, 44_000), comments: comments().filter((c) => c.top && c.text && c.author !== "AutoModerator").slice(0, 12).map((c) => cut(c.text, 2000)), closed: closed(post), rules: rules(), made: madeAt(post) } };
  }

  // --- The comment box

  /** The main comment box: in the composer itself or in its shadow root. Boxes inside comments are replies to people, so they don't count. */
  function editor() {
    if (old) return document.querySelector(".commentarea > .usertext textarea[name='text']");
    for (const host of document.querySelectorAll("comment-composer-host, shreddit-composer")) {
      if (host.closest("shreddit-comment")) continue;
      const box = deep('[contenteditable="true"]', host) ?? (host.shadowRoot && deep('[contenteditable="true"]', host.shadowRoot));
      if (box) return box;
    }
    return null;
  }
  const value = (el) => ("value" in el ? el.value : text(el));
  const squash = (s) => s.replace(/\s+/g, " ").trim();
  const bare = (s) => s.replace(/[^\p{L}\p{N}]+/gu, ""); // Reddit turns "- a" into a list and "*a*" into italics

  async function openEditor() {
    if (editor()) return editor();
    const door = deep('comment-composer-host faceplate-textarea-input, faceplate-textarea-input[data-testid="trigger-button"], [data-testid="trigger-button"]');
    if (!door) return null;
    door.scrollIntoView({ block: "center" });
    (door.shadowRoot?.querySelector("textarea") ?? door).focus?.();
    door.click();
    for (let i = 0; i < 30 && !editor(); i++) await wait(100);
    return editor();
  }

  async function fill(id, body) {
    if (threadId() !== id) return { error: "You moved to another page. Go back to the thread and try again." };
    const el = await openEditor();
    if (!el) return { error: "Couldn't find the comment box. Check that you're logged in to Reddit, or copy the reply and paste it yourself.", copy: true };
    const has = squash(value(el));
    if (has === squash(body)) return follow(id, el);
    if (has) return { error: "There's already something in the comment box. Clear it first.", copy: true };
    el.scrollIntoView({ block: "center" });
    el.focus();
    if ("value" in el) {
      el.value = body;
      el.dispatchEvent(new Event("input", { bubbles: true }));
    } else {
      // A paste, the way the editor expects one, so paragraphs stay paragraphs
      const data = new DataTransfer();
      data.setData("text/plain", body);
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
      await wait(200);
      if (!squash(value(el))) document.execCommand("insertText", false, body);
    }
    await wait(200);
    if (squash(value(el)) !== squash(body)) return { error: "The comment box didn't take the reply cleanly. Copy it and paste it yourself.", copy: true };
    return follow(id, el);
  }

  // After the box is filled, watch for the comment to appear, so the reply is noted with its link and as it was posted.
  let stop = null;
  function follow(id, el) {
    stop?.();
    const before = new Set(comments().map((c) => c.id));
    let last = squash(value(el));
    const timer = setInterval(() => {
      if (threadId() !== id) return stop();
      const now = editor();
      const typed = now ? squash(value(now)) : "";
      if (typed.length > 0) last = typed;
      const mine = comments().find((c) => c.id && !before.has(c.id) && last && bare(c.text) === bare(last));
      if (!mine) return;
      stop();
      const sub = location.pathname.split("/")[2];
      chrome.runtime.sendMessage({ to: "posted", id, body: mine.text, url: `https://www.reddit.com/r/${sub}/comments/${id}/comment/${mine.id}/` }).catch(() => {});
    }, 700);
    const end = setTimeout(() => stop?.(), 30 * 60_000);
    stop = () => {
      clearInterval(timer);
      clearTimeout(end);
      stop = null;
    };
    return { ok: true };
  }

  chrome.runtime.onMessage.addListener((m, from, reply) => {
    if (from.id !== chrome.runtime.id) return;
    if (m.to === "page" && m.what === "read") {
      read().then(reply, () => reply({ error: "Couldn't read this page. Reload it and try again.", reload: true }));
      return true;
    }
    if (m.to === "page" && m.what === "fill") {
      fill(m.id, m.body).then(reply, () => reply({ error: "Couldn't fill in the comment box. Copy the reply and paste it yourself.", copy: true }));
      return true;
    }
  });
})();
