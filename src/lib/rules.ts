// What may be posted, and when. Pure, so the web app and the extension get the same answer. The limits are fixed on
// purpose: there is no setting that turns them off.

export const DAILY_LIMIT = 3;
export const DAY = 86_400_000;
export const MAX_REPLY = 10_000; // Reddit's own limit for a comment

export type Sent = { sub: string; postedAt: number };

/** Whether another reply may go out now: 3 in any 24 hours, one per community. */
export function pace(sent: Sent[], sub: string, now: number): { ok: true; left: number } | { ok: false; why: string; until: number } {
  const recent = sent.filter((r) => r.postedAt > now - DAY).sort((a, b) => a.postedAt - b.postedAt);
  const same = recent.filter((r) => r.sub.toLowerCase() === sub.toLowerCase()).at(-1);
  if (same) return { ok: false, why: `You replied in r/${sub} in the last 24 hours.`, until: same.postedAt + DAY };
  if (recent.length >= DAILY_LIMIT) return { ok: false, why: `You've posted ${DAILY_LIMIT} replies in the last 24 hours.`, until: recent[recent.length - DAILY_LIMIT].postedAt + DAY };
  return { ok: true, left: DAILY_LIMIT - recent.length };
}

const LINK = /\bhttps?:\/\/\S+|\bwww\.\S+|\b[a-z0-9][a-z0-9-]*\.(?:com|io|ai|app|dev|co|net|org|so|xyz|me|shop|store|gg)\b(?:\/\S*)?/gi;
const OWNS = /\b(?:i|we)(?:'m| am|'re| are|'ve)?(?: \w+){0,3} (?:made|make|making|built|build|building|created|run|running|own|founded|work (?:on|at|for)|working on|develop(?:ed|ing)?|sell)\b|\bmy (?:own )?(?:\w+ )?(?:app|tool|product|company|startup|shop|store|project|site|business|team)\b|\b(?:i'm|i am) (?:the|one of the) (?:dev|developer|maker|creator|owner|guy behind|person behind)\b|\b(?:it's|its|is|that's|which is) (?:mine|ours)\b|\bfounder\b|\bco-?founder\b|\bdisclosure\b|\bdisclaimer\b|\bbiased\b|\baffiliated\b/i;

export function mentions(body: string, name: string): number {
  const n = name.trim();
  if (!n) return 0;
  const safe = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return (body.match(new RegExp(`(?<![\\p{L}\\p{N}])${safe}(?![\\p{L}\\p{N}])`, "giu")) ?? []).length;
}

/** Problems with a reply. `stop` ones block it, `warn` ones are advice. */
export function checkReply(body: string, product: { name: string }): { stop: string[]; warn: string[] } {
  const text = body.trim();
  const stop: string[] = [];
  const warn: string[] = [];
  if (!text) stop.push("The reply is empty.");
  if (text.length > MAX_REPLY) stop.push("Reddit comments can be up to 10,000 characters.");
  const links = (text.match(LINK) ?? []).filter((l) => l.toLowerCase() !== product.name.trim().toLowerCase());
  if (links.length) stop.push(`Take out the link (${links[0]}). Links get replies removed.`);
  const named = mentions(text, product.name);
  if (named && !OWNS.test(text.replace(/’/g, "'"))) stop.push(`Say that ${product.name} is yours.`);
  if (named > 1) warn.push(`${product.name} is named ${named} times. Once is enough.`);
  if (text.length > 1200) warn.push("That's long for a comment. Shorter ones get read.");
  return { stop, warn };
}

const ASKS = /\?|\blooking for\b|\brecommend|\balternatives? to\b|\bany(?:one| tool| app)\b|\bwhat (?:do|are) you (?:all )?us(?:e|ing)\b|\bhow do (?:you|i)\b|\bis there\b|\bsuggest|\bneed (?:a|an|some|help)\b|\bbest\b|\bstruggling\b/i;

/** A cheap first look at a fresh post, so the AI is only paid to read ones that could fit: it asks something, and names the topic or a competitor. */
export function worthReading(text: string, words: string[]): boolean {
  return ASKS.test(text) && words.some((w) => mentions(text, w) > 0);
}

/** The extension's version this app was made with. The extension reports its own, so an old one can be pointed out. */
export const EXTENSION = "0.2.0";
