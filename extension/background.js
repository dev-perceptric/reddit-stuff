// Talks to the app for the panel and the page. The token stays here and in the panel, never in the page.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

async function call(op, body) {
  const { app, token } = await chrome.storage.local.get(["app", "token"]);
  if (!app || !token) return { error: "Connect the app first.", setup: true };
  let res;
  try {
    res = await fetch(`${app}/api/ext/${op}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body ?? {}) });
  } catch {
    return { error: `The app isn't answering at ${app}. Is it running?`, offline: true };
  }
  const json = await res.json().catch(() => null);
  if (!json) return { error: `Something else is answering at ${app}.` };
  return res.status === 401 ? { ...json, setup: true } : json;
}

// A reply that went up while the app was off is kept and sent later, so the daily limit stays right.
async function report(r) {
  const { waiting = [] } = await chrome.storage.local.get("waiting");
  const left = [];
  for (const w of [...waiting.filter((x) => x.id !== r?.id), ...(r ? [r] : [])]) {
    const out = await call("posted", w);
    if (out.offline || out.setup) left.push(w);
  }
  await chrome.storage.local.set({ waiting: left });
}

chrome.runtime.onMessage.addListener((m, from, reply) => {
  if (from.id !== chrome.runtime.id) return;
  // Only our own panel may use the app; a page's script can only say that a reply went up
  const panel = from.url?.startsWith(chrome.runtime.getURL(""));
  if (m.to === "app" && panel) {
    report(null).then(() => call(m.op, m.body)).then(reply);
    return true;
  }
  if (m.to === "posted" && !panel) {
    report({ id: m.id, body: m.body, url: m.url }).then(() => {
      chrome.runtime.sendMessage({ to: "panel", what: "changed" }).catch(() => {});
      reply(true);
    });
    return true;
  }
});
