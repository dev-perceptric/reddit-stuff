// The one way to reach the app, for the panel and the background script. An answer with `error` always says what helps:
// `fix` is "setup" (the token), "offline" (the app is off), "settings" (a key in the app) or "retry".
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- used by the files that load this one
async function callApp(op, body, { signal, ms = 60_000 } = {}) {
  const { app, token } = await chrome.storage.local.get(["app", "token"]);
  if (!app || !token) return { error: "Connect the app first.", fix: "setup" };
  const limit = AbortSignal.timeout(ms);
  try {
    const res = await fetch(`${app}/api/ext/${op}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}`, "x-version": chrome.runtime.getManifest().version },
      body: JSON.stringify(body ?? {}),
      signal: signal ? AbortSignal.any([signal, limit]) : limit,
    });
    const json = await res.json().catch(() => null);
    if (!json) return { error: `Something else is answering at ${app}.`, fix: "setup" };
    return res.status === 401 ? { ...json, fix: "setup" } : json;
  } catch {
    if (signal?.aborted) return { error: "Stopped.", stopped: true };
    if (limit.aborted) return { error: "That took too long.", fix: "retry" };
    return { error: "The app isn't running.", fix: "offline" };
  }
}
