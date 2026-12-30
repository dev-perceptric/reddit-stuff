import Link from "next/link";
import { ArrowUpRight, Play } from "lucide-react";
import { ActionButton, Refresh } from "@/components/client";
import { ago, Badge, buttonLook, Card, Empty, Meter, Note, Page, Tabs, type Tone } from "@/components/ui";
import { runNow, scoreNow, skipAction } from "../actions";
import { all, one } from "@/lib/db";
import { env } from "@/lib/env";
import { lastRun, waitingFor } from "@/lib/jobs";
import { getMeta, settings } from "@/lib/settings";
import { getProduct, type Thread } from "@/lib/store";

type Row = Thread & { rank: number | null; query: string | null };
const INTENT: Record<string, [string, Tone]> = { wants_tool: ["wants a tool", "green"], comparing: ["comparing", "blue"], has_problem: ["has the problem", "amber"], other: ["other", "gray"] };
const VIEWS = { open: "To answer", low: "Low score", skipped: "Skipped", closed: "Closed" } as const;
type View = keyof typeof VIEWS;

// Communities you said no to disappear everywhere
const SEEN = "t.sub not in (select name from subreddits where state = 'rejected')";
const WHERE: Record<View, string> = {
  open: `t.state = 'open' and (t.score >= ?1 or t.score is null) and ${SEEN}`,
  low: `t.state = 'open' and t.score < ?1 and ${SEEN}`,
  skipped: `t.state = 'skipped' and ?1 = ?1 and ${SEEN}`,
  closed: `t.state = 'closed' and ?1 = ?1 and ${SEEN}`,
};

function Steps() {
  const steps = [
    { done: !!getProduct(), text: "Tell it about your product", href: "/setup" },
    { done: env.claude(), text: "Connect Claude", href: "/settings" },
    { done: env.dfs() !== null, text: "Connect DataForSEO", href: "/settings" },
    { done: !!one("select 1 from searches where state = 'approved'"), text: "Approve searches", href: "/setup" },
  ];
  if (steps.every((s) => s.done)) return null;
  const next = steps.find((s) => !s.done);
  return (
    <Card title="Before the first run" className="mx-auto mb-6 max-w-xl">
      <ol className="divide-y divide-line">
        {steps.map((s) => (
          <li key={s.text} className="flex min-h-12 items-center gap-3 px-4 py-2">
            <span aria-hidden="true" className={`size-[9px] ${s.done ? "bg-tone-green" : "shadow-[inset_0_0_0_1px_var(--text-tertiary)]"}`} />
            <span className={s.done ? "text-muted" : ""}>{s.text}</span>
            <span className="sr-only">{s.done ? "done" : "to do"}</span>
            {s === next ? <Link href={s.href} className={`ml-auto ${buttonLook("primary", "sm")}`}>Open</Link> : null}
          </li>
        ))}
      </ol>
    </Card>
  );
}

export default async function Threads({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const show = (await searchParams).show;
  const view: View = show && Object.hasOwn(VIEWS, show) ? (show as View) : "open";
  const min = settings().minScore;
  const rows = all<Row>(
    `select t.*, h.rank, s.query from threads t left join hits h on h.rowid = (select rowid from hits where thread_id = t.id order by rank limit 1) left join searches s on s.id = h.search_id
     where ${WHERE[view]} order by t.score is null, t.score desc, t.first_seen desc limit 200`, min);
  const count = (v: View) => one<{ n: number }>(`select count(*) n from threads t where ${WHERE[v]}`, min)!.n;
  const last = lastRun();
  const working = last?.state === "working";
  const left = working ? waitingFor(last.id) : 0;
  const aiError = getMeta("ai:error");
  const unscored = one<{ n: number }>(`select count(*) n from threads t where t.state = 'open' and t.score is null and ${SEEN}`)!.n;
  const ready = !!getProduct() && !!env.dfs();

  return (
    <Page
      title="Threads"
      tabs={<Tabs label="Threads" tabs={(Object.keys(VIEWS) as View[]).map((v) => ({ href: v === "open" ? "/" : `/?show=${v}`, label: VIEWS[v], count: count(v), on: v === view }))} />}
      actions={
        <>
          <span className="font-mono text-[12px] text-faint">
            {working ? `searching, ${left} to go` : last ? `${last.fresh} new, ${ago(last.finished_at ?? last.started_at)}` : ready ? `next run at ${settings().hour}:00` : ""}
          </span>
          {working ? <Refresh /> : ready ? <ActionButton action={runNow} variant="primary" size="md"><Play />Search now</ActionButton> : null}
        </>
      }
    >
      <div className="mx-auto flex max-w-5xl flex-col gap-4">
        <Steps />
        {last?.state === "failed" ? <Note>The last search didn&apos;t finish. {last.note}</Note> : last?.note ? <Note tone="amber">{last.note}</Note> : null}
        {unscored && aiError ? (
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex-1"><Note tone="amber">{unscored} threads aren&apos;t scored yet. {aiError}</Note></div>
            <ActionButton action={scoreNow}>Score now</ActionButton>
          </div>
        ) : null}
        {rows.length ? (
          <Card>
            <ul className="divide-y divide-line">
              {rows.map((t) => {
                const [word, tone] = INTENT[t.intent] ?? ["not scored", "gray"];
                return (
                  <li key={t.id} className="flex flex-wrap items-start gap-x-5 gap-y-3 px-4 py-4">
                    <div className="w-[68px] shrink-0 pt-0.5">
                      <span className="block font-serif text-[30px] leading-none font-light">{t.score ?? "–"}</span>
                      {t.score != null ? <Meter value={t.score / 100} label={`Score ${t.score} of 100`} className="mt-2" /> : null}
                    </div>
                    <div className="min-w-[14rem] flex-1">
                      <h2 className="font-sans text-[15px] leading-snug font-medium tracking-normal">{t.title}</h2>
                      <p className="mt-1 text-[13px] text-muted">{t.state === "closed" ? t.why : t.reason || t.snippet}</p>
                      <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                        <Badge tone={tone}>{word}</Badge>
                        <span className="font-mono text-[12px] text-muted">r/{t.sub}</span>
                        <span className="font-mono text-[12px] text-faint">{t.source === "reddit" ? `posted ${ago(t.first_seen)}` : t.rank ? `#${t.rank} on Google for "${t.query}"` : `opened ${ago(t.first_seen)}`}</span>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {t.state !== "closed" ? <ActionButton action={skipAction} variant="plain" values={{ id: t.id, on: t.state === "open" ? "1" : "0" }}>{t.state === "open" ? "Skip" : "Bring back"}</ActionButton> : null}
                      <a href={t.url} target="_blank" rel="noreferrer" className={buttonLook("ghost", "sm")}>Open<ArrowUpRight /></a>
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>
        ) : (
          <Empty title={view === "open" ? "Nothing to answer yet" : "Nothing here"}>
            {view === "open" ? (working ? "Results usually come in within a few minutes." : last ? "New threads show up after the next search." : null) : null}
          </Empty>
        )}
      </div>
    </Page>
  );
}
