// Opens the panel, and passes on replies the page saw go up. The token never reaches the page.
importScripts("api.js");
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

// A reply that went up while the app was off is kept and sent later, so the daily limit stays right.
let busy = Promise.resolve();
function report(r) {
  return (busy = busy.catch(() => {}).then(async () => {
    const { waiting = [] } = await chrome.storage.local.get("waiting");
    const list = [...waiting.filter((x) => x.id !== r?.id), ...(r ? [r] : [])];
    if (!list.length) return;
    await chrome.storage.local.set({ waiting: list });
    const left = [];
    for (const w of list) {
      const out = await callApp("posted", w);
      if (out.fix) left.push(w);
    }
    await chrome.storage.local.set({ waiting: left });
  }));
}

chrome.runtime.onMessage.addListener((m, from, reply) => {
  if (from.id !== chrome.runtime.id) return;
  if (m.to !== "posted" && m.to !== "flush") return;
  report(m.to === "posted" ? { id: m.id, body: m.body, url: m.url } : null).then(() => {
    if (m.to === "posted") chrome.runtime.sendMessage({ to: "panel", what: "posted", id: m.id }).catch(() => {});
    reply(true);
  });
  return true;
});
