import Link from "next/link";
import { ArrowUpRight, Play, RotateCw } from "lucide-react";
import { ActionButton } from "@/components/client";
import { ago, Badge, buttonLook, Card, Empty, Meter, Note, Page, Tabs, type Tone } from "@/components/ui";
import { runNow, scoreNow, skipAction } from "../actions";
import { all, one } from "@/lib/db";
import { env } from "@/lib/env";
import { lastRun, waitingFor } from "@/lib/jobs";
import { DAILY_LIMIT, DAY, EXTENSION, pace } from "@/lib/rules";
import { getMeta, settings } from "@/lib/settings";
import { getProduct, picks, sent, type Thread } from "@/lib/store";

type Row = Thread & { rank: number | null; query: string | null; drafted: number };
const INTENT: Record<string, [string, Tone]> = { wants_tool: ["wants a tool", "green"], comparing: ["comparing", "blue"], has_problem: ["has the problem", "amber"], other: ["other", "gray"] };
const VIEWS = { open: "To answer", low: "Low score", skipped: "Skipped", closed: "Closed" } as const;
type View = keyof typeof VIEWS;
const PAGE = 40;

// Communities you said no to disappear everywhere
const SEEN = "t.sub not in (select name from subreddits where state = 'rejected')";
const WHERE: Record<View, string> = {
  open: `t.state = 'open' and (t.score >= ?1 or t.score is null) and ${SEEN}`,
  low: `t.state = 'open' and t.score < ?1 and ${SEEN}`,
  skipped: `t.state = 'skipped' and ?1 = ?1 and ${SEEN}`,
  closed: `t.state = 'closed' and ?1 = ?1 and ${SEEN}`,
};
const EMPTY: Record<View, [string, string]> = {
  open: ["Nothing to answer yet", "New threads show up after the next search."],
  low: ["Nothing scored low", "Threads that don't fit your product well end up here."],
  skipped: ["Nothing skipped", "Threads you skip wait here, in case you change your mind."],
  closed: ["Nothing closed", "Locked, archived and removed threads end up here."],
};

const clock = (at: number) => new Date(at).toLocaleTimeString("en", { hour: "numeric", minute: "2-digit" });

/** What's left to set up, one step at a time. */
function Steps() {
  const steps = [
    { done: !!getProduct(), name: "your product", text: "Paste its link, and it works out who would want it.", href: "/setup" },
    { done: env.claude(), name: "Claude", text: "Scores threads and drafts replies.", href: "/settings" },
    { done: env.dfs() !== null, name: "DataForSEO", text: "Searches Google for you.", href: "/settings" },
    { done: !!one("select 1 from searches where state = 'approved'"), name: "approve searches", text: "Say yes to the ones your buyers would type.", href: "/setup" },
    { done: !!getMeta("ext:seen") || !!one("select 1 from replies"), name: "the Chrome extension", text: "It drafts replies and puts them in Reddit's comment box.", href: "/settings#extension" },
  ];
  const next = steps.find((s) => !s.done);
  if (!next) return null;
  const done = steps.filter((s) => s.done).length;
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 p-5">
        <div className="min-w-0 basis-[16rem] grow">
          <div className="mb-2 flex items-center gap-2.5">
            <span className="flex gap-[3px]" aria-hidden="true">
              {steps.map((s) => <span key={s.name} className={`size-[9px] ${s.done ? "bg-tone-green" : s === next ? "bg-signal" : "shadow-[inset_0_0_0_1px_var(--text-light)]"}`} />)}
            </span>
            <span className="font-mono text-[12px] text-muted">{done} of {steps.length} set up</span>
          </div>
          <h2 className="text-[21px]">Next: {next.name}</h2>
          <p className="mt-1 text-[14px] text-muted">{next.text}</p>
        </div>
        <Link href={next.href} className={buttonLook()}>{done ? "Continue" : "Start"}</Link>
      </div>
    </Card>
  );
}

function Meta({ t, now }: { t: Thread; now: number }) {
  return (
    <span className="font-mono text-[12px] text-muted [overflow-wrap:anywhere]">
      r/{t.sub}
      {t.made_at ? <span className="text-faint">, posted {ago(t.made_at, now)}</span> : null}
    </span>
  );
}

const Go = ({ t, primary }: { t: Thread; primary?: boolean }) => (
  <a href={t.url} target="_blank" rel="noreferrer" className={buttonLook(primary ? "primary" : "ghost", "sm")}>
    Reply on Reddit<ArrowUpRight />
  </a>
);
const Skip = ({ t }: { t: Thread }) =>
  t.state === "open" ? (
    <ActionButton action={skipAction} variant="plain" said="Skipped." values={{ id: t.id, on: "1" }} undo={{ id: t.id, on: "0" }} label={`Skip ${t.title}`}>Skip</ActionButton>
  ) : (
    <ActionButton action={skipAction} variant="ghost" said="Back in To answer." values={{ id: t.id, on: "0" }} label={`Bring back ${t.title}`}>Bring back</ActionButton>
  );

/** The few worth today's replies, so nobody has to pick 3 out of 60. */
function Today({ list, now }: { list: Thread[]; now: number }) {
  const day = sent().filter((r) => r.postedAt > now - DAY);
  const left = Math.max(0, DAILY_LIMIT - day.length);
  const full = pace(day, "", now);
  return (
    <section aria-labelledby="today" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 id="today" className="text-[21px]">Best for today</h2>
        <span className="flex gap-[3px]" aria-hidden="true">
          {Array.from({ length: DAILY_LIMIT }, (_, i) => <span key={i} className={`size-[9px] ${i < left ? "bg-signal" : "shadow-[inset_0_0_0_1px_var(--text-light)]"}`} />)}
        </span>
        <span className="font-mono text-[12px] text-muted">{left} of {DAILY_LIMIT} replies left</span>
      </div>
      {list.length ? (
        <>
          <ul className={`grid gap-px overflow-hidden rounded-lg bg-line shadow-card ${list.length === 3 ? "lg:grid-cols-3" : list.length === 2 ? "md:grid-cols-2" : ""}`}>
            {list.map((t, i) => (
              <li key={t.id} className="flex min-w-0 flex-col gap-3 bg-panel p-5">
                <div className="flex items-center gap-3">
                  <span className="num font-serif text-[34px] leading-none font-light">{t.score}</span>
                  <Meter value={(t.score ?? 0) / 100} label={`Score ${t.score} of 100`} className="flex-1" />
                </div>
                <h3 title={t.title} className="line-clamp-3 text-[19px] leading-[1.25] [overflow-wrap:anywhere]">{t.title}</h3>
                <p className="line-clamp-3 text-[13px] text-muted">{t.reason}</p>
                <div className="mt-auto flex flex-col gap-3 pt-1">
                  <Meta t={t} now={now} />
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Go t={t} primary={i === 0} />
                    <Skip t={t} />
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <p className="text-[13px] text-muted">On Reddit, click the reddit-stuff icon in Chrome&apos;s toolbar. It drafts your reply and puts it in the comment box.</p>
        </>
      ) : (
        <p className="rounded-lg bg-panel px-5 py-4 text-[14px] text-body shadow-card">
          {full.ok ? "The good ones left are in communities you've answered in the last 24 hours." : `That's all ${DAILY_LIMIT} for now. The next reply opens at ${clock(full.until)}.`}
        </p>
      )}
    </section>
  );
}

const load = (view: View, shown: number) => {
  const min = settings().minScore;
  return {
    now: Date.now(),
    rows: all<Row>(
      `select t.*, h.rank, s.query, exists (select 1 from drafts d where d.thread_id = t.id and d.action = 'reply') drafted
       from threads t left join hits h on h.rowid = (select rowid from hits where thread_id = t.id order by rank limit 1) left join searches s on s.id = h.search_id
       where ${WHERE[view]} order by t.score is null, t.score desc, t.first_seen desc limit ?2`, min, shown),
    count: (v: View) => one<{ n: number }>(`select count(*) n from threads t where ${WHERE[v]}`, min)!.n,
    unscored: one<{ n: number }>(`select count(*) n from threads t where t.state = 'open' and t.score is null and ${SEEN}`)!.n,
  };
};

export default async function Threads({ searchParams }: { searchParams: Promise<{ show?: string; n?: string }> }) {
  const { show, n } = await searchParams;
  const view: View = show && Object.hasOwn(VIEWS, show) ? (show as View) : "open";
  const shown = Math.min(5000, Math.max(PAGE, Math.floor(Number(n)) || PAGE));
  const { now, rows, count, unscored } = load(view, shown);
  const total = count(view);
  const best = view === "open" ? picks(now) : [];
  const rest = rows.filter((r) => !best.some((b) => b.id === r.id));
  const last = lastRun();
  const working = last?.state === "working";
  const left = working ? waitingFor(last.id) : 0;
  const aiError = getMeta("ai:error");
  const ready = !!getProduct() && !!env.dfs() && !!one("select 1 from searches where state = 'approved'");
  const old = getMeta("ext:seen") && getMeta("ext:version") !== EXTENSION;
  const any = count("open") + count("low") + count("skipped") + count("closed") > 0;

  return (
    <Page
      title="Threads"
      tabs={any ? <Tabs label="Threads" tabs={(Object.keys(VIEWS) as View[]).map((v) => ({ href: v === "open" ? "/" : `/?show=${v}`, label: VIEWS[v], count: count(v), on: v === view }))} /> : null}
      actions={
        <>
          <span className="num font-mono text-[12px] text-faint" role="status">
            {working ? (left ? `searching, ${left} to go` : "scoring") : last ? `${last.fresh} new, ${ago(last.finished_at ?? last.started_at, now)}` : ready ? `next search at ${settings().hour}:00` : ""}
          </span>
          {ready && !working ? <ActionButton action={runNow} size="md" variant={any ? "ghost" : "primary"}><Play />Search now</ActionButton> : null}
        </>
      }
    >
      <div className="mx-auto flex max-w-5xl flex-col gap-6">
        <Steps />
        {old ? <Note tone="amber">The Chrome extension is out of date. Open chrome://extensions and press the reload arrow on reddit-stuff.</Note> : null}
        {last?.state === "failed" ? (
          <Note action={ready ? <ActionButton action={runNow}><RotateCw />Try again</ActionButton> : null}>The last search didn&apos;t finish. {last.note}</Note>
        ) : last?.note ? (
          <Note tone="amber">{last.note}</Note>
        ) : null}
        {unscored && aiError ? <Note tone="amber" action={<ActionButton action={scoreNow}><RotateCw />Score now</ActionButton>}>{unscored === 1 ? "1 thread isn't" : `${unscored} threads aren't`} scored yet. {aiError}</Note> : null}

        {view === "open" && total ? <Today list={best} now={now} /> : null}

        {rest.length ? (
          <section className="flex flex-col gap-3">
            {view === "open" ? <h2 className="text-[21px]">Everything else</h2> : null}
            <Card>
              <ul className="divide-y divide-line">
                {rest.map((t) => {
                  const [word, tone] = INTENT[t.intent] ?? ["not scored", "gray"];
                  return (
                    <li key={t.id} className="flex flex-wrap items-start gap-x-5 gap-y-3 px-4 py-4">
                      <div className="w-[52px] shrink-0">
                        <span className="num block font-serif text-[26px] leading-none font-light">{t.score ?? "–"}</span>
                        {t.score != null ? <Meter value={t.score / 100} label={`Score ${t.score} of 100`} className="mt-2" /> : null}
                      </div>
                      <div className="min-w-0 basis-[14rem] grow">
                        <h3 title={t.title} className="line-clamp-2 font-sans text-[15px] leading-snug font-medium tracking-normal [overflow-wrap:anywhere]">{t.title}</h3>
                        <p className="mt-1 line-clamp-2 max-w-[65ch] text-[13px] text-muted">{t.state === "closed" ? t.why : t.reason || t.snippet}</p>
                        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                          <Badge tone={tone}>{word}</Badge>
                          {t.drafted ? <Badge>draft ready</Badge> : null}
                          <Meta t={t} now={now} />
                          {t.rank ? <span title={`Searched: ${t.query}`} className="font-mono text-[12px] text-faint">#{t.rank} on Google</span> : null}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5 max-sm:pl-[72px]">
                        {t.state !== "closed" ? <Skip t={t} /> : null}
                        {t.state === "open" ? <Go t={t} /> : <a href={t.url} target="_blank" rel="noreferrer" className={buttonLook("plain", "sm")}>Open<ArrowUpRight /></a>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Card>
            {total > rows.length ? (
              <Link scroll={false} href={`/?${view === "open" ? "" : `show=${view}&`}n=${shown + PAGE}`} className={`${buttonLook("ghost", "md")} self-center`}>
                Show more ({total - rows.length} left)
              </Link>
            ) : null}
          </section>
        ) : !total && (any || ready) ? (
          <Empty title={working && view === "open" ? "Searching Google" : EMPTY[view][0]}>{working && view === "open" ? "Results usually come in within a few minutes. You can leave this page." : EMPTY[view][1]}</Empty>
        ) : null}
      </div>
    </Page>
  );
}
