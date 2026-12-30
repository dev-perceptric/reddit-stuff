// Turning any Reddit address into one thread, so the same thread never shows up twice. Pure.

export type ThreadRef = { id: string; sub: string; url: string };

const HOST = /^(?:[a-z0-9-]+\.)*reddit\.com$/;

function parse(raw: string): URL | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return HOST.test(u.hostname.toLowerCase()) ? u : null;
  } catch {
    return null;
  }
}

/** The thread an address belongs to: old., m. and np. hosts, tracking and ?tl= translations, and links to one comment all give the same one. */
export function threadOf(raw: string): ThreadRef | null {
  const u = parse(raw);
  // Posts on a person's own profile (/user/...) aren't a community, so they don't match.
  const m = u && /^\/r\/([A-Za-z0-9_]{2,21})\/comments\/([A-Za-z0-9]{4,10})(?:\/|$)/i.exec(u.pathname);
  if (!m) return null;
  const sub = m[1];
  const id = m[2].toLowerCase();
  return { id, sub, url: `https://www.reddit.com/r/${sub}/comments/${id}/` };
}

/** The community in an address, for pages that aren't a thread. */
export function subOf(raw: string): string | null {
  const u = parse(raw);
  const m = u && /^\/r\/([A-Za-z0-9_]{2,21})(?:\/|$)/i.exec(u.pathname);
  return m ? m[1] : null;
}

/** "r/SaaS", "/r/saas/" or a full link, as "SaaS". Null when it can't be a community. */
export function cleanSub(raw: string): string | null {
  const s = raw.trim();
  const fromUrl = /reddit\.com/i.test(s) ? subOf(/^https?:/i.test(s) ? s : `https://${s}`) : null;
  const name = fromUrl ?? s.replace(/^\/?r\//i, "").replace(/\/+$/, "");
  if (/^(all|popular)$/i.test(name)) return null;
  return /^[A-Za-z0-9][A-Za-z0-9_]{1,20}$/.test(name) ? name : null;
}

/** A link to one comment, or null. The id is what Reddit's API calls t1_<id>. */
export function commentOf(raw: string): { id: string; thread: ThreadRef; url: string } | null {
  const thread = threadOf(raw);
  const u = parse(raw);
  if (!thread || !u) return null;
  const parts = u.pathname.split("/").filter(Boolean); // r, sub, comments, id, slug or "comment", comment id
  const id = parts[5]?.toLowerCase();
  if (!id || !/^[a-z0-9]{4,10}$/.test(id)) return null;
  return { id, thread, url: `${thread.url}comment/${id}/` };
}

/** Google cuts titles and adds " : r/SaaS" or " - Reddit". */
export function cleanTitle(raw: string): string {
  return raw
    .replace(/\s*[-|–:]\s*Reddit\s*$/i, "")
    .replace(/\s*[-|–:]\s*r\/[A-Za-z0-9_]+\s*$/i, "")
    .replace(/^r\/[A-Za-z0-9_]+\s+on\s+Reddit:\s*/i, "")
    .trim();
}
