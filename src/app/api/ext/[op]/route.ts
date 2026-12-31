import * as z from "zod/v4";
import { AiError } from "@/lib/ai";
import { validToken } from "@/lib/auth";
import { score } from "@/lib/jobs";
import { DAILY_LIMIT, EXTENSION } from "@/lib/rules";
import { setMeta, settings } from "@/lib/settings";
import { check, draft, getProduct, getThread, lastDraft, mayPost, Oops, picks, posted, savePage, skip } from "@/lib/store";
import { threadOf } from "@/lib/redditUrl";

// What the Chrome extension calls. It signs in with its own token, and nothing here posts to Reddit.

const Page = z.object({ url: z.string().max(2000), title: z.string().max(400), body: z.string().max(45_000), comments: z.array(z.string().max(10_500)).max(12), closed: z.string().max(200), rules: z.string().max(12_000), made: z.number().int().positive().nullish() });
const Id = z.string().regex(/^[a-z0-9]{4,10}$/);
const Body = z.string().max(12_000);

function view(id: string) {
  const t = getThread(id);
  if (!t) return null;
  const p = mayPost(t.sub);
  return { id: t.id, sub: t.sub, title: t.title, state: t.state, why: t.why, score: t.score, reason: t.reason, made: t.made_at, readFrom: t.read_from, draft: lastDraft(id) ?? null, left: p.ok ? p.left : 0, hold: p.ok || t.state === "replied" ? "" : p.why };
}

/** What to answer next, for the panel's list. */
const next = () => picks().map((t) => ({ id: t.id, sub: t.sub, url: t.url, title: t.title, score: t.score }));

const OPS: Record<string, (b: unknown) => unknown> = {
  status: () => ({ product: getProduct()?.name ?? "", limit: DAILY_LIMIT, minScore: settings().minScore, version: EXTENSION, next: next() }),
  // What we already know about a page. Free, so the panel can ask on every page.
  known: (b) => {
    const ref = threadOf(z.object({ url: z.string().max(2000) }).parse(b).url);
    return { thread: ref ? view(ref.id) : null };
  },
  read: async (b) => {
    if (!getProduct()) throw new Oops("Set up your product in the app first.");
    const { thread, changed } = savePage(Page.parse(b));
    let note = "";
    let fix = "";
    if (changed && thread.state === "open")
      try {
        await score([thread]);
      } catch (e) {
        if (!(e instanceof AiError)) throw e;
        note = e.message;
        fix = e.kind === "account" ? "settings" : "retry";
      }
    return { thread: view(thread.id), note, fix };
  },
  draft: async (b) => {
    const { id, ask, current } = z.object({ id: Id, ask: z.string().max(500).default(""), current: Body.default("") }).parse(b);
    await draft(id, ask, current);
    return { thread: view(id) };
  },
  check: (b) => {
    const { id, body } = z.object({ id: Id, body: Body }).parse(b);
    return check(id, body);
  },
  posted: (b) => {
    const { id, body, url } = z.object({ id: Id, body: Body, url: z.string().max(2000).default("") }).parse(b);
    posted(id, body, url);
    return { thread: view(id), next: next() };
  },
  skip: (b) => {
    const { id, on } = z.object({ id: Id, on: z.boolean() }).parse(b);
    skip(id, on);
    return { thread: view(id) };
  },
};

export async function POST(req: Request, { params }: { params: Promise<{ op: string }> }) {
  if (!validToken(req.headers.get("authorization"))) return Response.json({ error: "The extension's token isn't right. Copy it again from Settings." }, { status: 401 });
  setMeta("ext:seen", String(Date.now()));
  setMeta("ext:version", (req.headers.get("x-version") ?? "").slice(0, 20));
  const { op } = await params;
  if (!Object.hasOwn(OPS, op)) return Response.json({ error: "Unknown request. Update the extension." }, { status: 404 });
  try {
    return Response.json(await OPS[op](await req.json().catch(() => ({}))));
  } catch (e) {
    // `fix` says what helps: trying again, or a change in the app's settings
    if (e instanceof AiError) return Response.json({ error: e.message, fix: e.kind === "account" ? "settings" : "retry" }, { status: 422 });
    if (e instanceof Oops) return Response.json({ error: e.message }, { status: 422 });
    if (e instanceof z.ZodError) return Response.json({ error: "The extension sent something unexpected. Reload the page and try again.", fix: "retry" }, { status: 400 });
    console.error("[ext]", op, e);
    return Response.json({ error: "Something went wrong in the app. Its log says what.", fix: "retry" }, { status: 500 });
  }
}
