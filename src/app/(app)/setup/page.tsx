import { ArrowUpRight, Check, Sparkles, X } from "lucide-react";
import { ActionButton, ActionForm } from "@/components/client";
import { areaClass, Badge, Card, Field, inputClass, Page } from "@/components/ui";
import { addSearchAction, addSubAction, approveAllAction, readPage, saveProfile, setSearchAction, setSubAction, suggestAction } from "../../actions";
import { PRICE } from "@/lib/dataforseo";
import { getMeta } from "@/lib/settings";
import { getProduct, MAX_SEARCHES, searches, subs, type State } from "@/lib/store";

const ADD = "flex flex-wrap items-center gap-2 [&>input]:min-w-[10rem] [&>input]:flex-1";
const ORDER: Record<State, number> = { suggested: 0, approved: 1, rejected: 2 };

function Choice({ state, values, action, what }: { state: State; values: Record<string, string>; action: typeof setSubAction; what: string }) {
  return (
    <span className="ml-auto flex shrink-0 items-center gap-1">
      {state !== "rejected" ? <ActionButton action={action} variant="plain" values={{ ...values, state: "rejected" }} label={`Turn off ${what}`}><X />{state === "approved" ? "Turn off" : "No"}</ActionButton> : null}
      {state !== "approved" ? <ActionButton action={action} values={{ ...values, state: "approved" }} label={`Approve ${what}`}><Check />{state === "rejected" ? "Turn on" : "Yes"}</ActionButton> : null}
    </span>
  );
}
const StateMark = ({ state }: { state: State }) => <Badge tone={state === "approved" ? "green" : state === "suggested" ? "blue" : "gray"}>{state === "approved" ? "on" : state === "suggested" ? "new" : "off"}</Badge>;

/** What's on or waiting for a yes, then the turned-off ones behind a line of their own. */
function fold<T extends { state: State }>(list: T[], row: (x: T) => React.ReactNode) {
  const off = list.filter((x) => x.state === "rejected");
  return (
    <>
      {list.filter((x) => x.state !== "rejected").map(row)}
      {off.length ? (
        <li>
          <details>
            <summary className="cursor-pointer px-4 py-3 text-[13px] text-muted hover:text-ink">Turned off ({off.length})</summary>
            <ul className="divide-y divide-line border-t border-line">{off.map(row)}</ul>
          </details>
        </li>
      ) : null}
    </>
  );
}

export default function Setup() {
  const p = getProduct();
  const voice = getMeta("voice");
  const S = subs().sort((a, b) => ORDER[a.state] - ORDER[b.state]);
  const Q = searches().sort((a, b) => ORDER[a.state] - ORDER[b.state]);
  const on = Q.filter((q) => q.state === "approved").length;
  const fresh = S.some((s) => s.state === "suggested" && !s.missing) || Q.some((q) => q.state === "suggested");
  return (
    <Page
      title="Setup"
      actions={
        p ? (
          <>
            {fresh ? <ActionButton action={approveAllAction} size="md">Approve all new</ActionButton> : null}
            <ActionButton action={suggestAction} variant="primary" size="md"><Sparkles />Suggest places</ActionButton>
          </>
        ) : null
      }
    >
      <div className="mx-auto grid max-w-6xl items-start gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="flex flex-col gap-6">
          <Card title={p ? "Read the page again" : "Your product"}>
            <div className="p-4">
              <ActionForm action={readPage} button={p ? "Read again" : "Read it"} busy="Reading it..." variant={p ? "ghost" : "primary"}>
                <Field label="Link">
                  <input name="url" defaultValue={p?.url} placeholder="yourproduct.com" className={inputClass} />
                </Field>
                <Field label="Or describe it">
                  <textarea name="text" rows={3} className={areaClass} />
                </Field>
              </ActionForm>
            </div>
          </Card>
          {p ? (
            <Card title="Profile">
              <div className="p-4">
                <ActionForm key={JSON.stringify([p, voice])} action={saveProfile} button="Save" variant="ghost" guard>
                  <Field label="Name"><input name="name" required defaultValue={p.name} className={inputClass} /></Field>
                  <Field label="What it is to you (every reply that names it says so)"><input name="relation" required defaultValue={p.relation} placeholder="I built it" className={inputClass} /></Field>
                  <Field label="What it does"><textarea name="summary" required rows={3} defaultValue={p.summary} className={areaClass} /></Field>
                  <Field label="Who buys it"><textarea name="audience" rows={2} defaultValue={p.audience} className={areaClass} /></Field>
                  <details className="border-t border-line pt-4">
                    <summary className="cursor-pointer text-[13px] text-muted hover:text-ink">Problems, competitors and topic words</summary>
                    <div className="mt-4 flex flex-col gap-4">
                      <Field label="Problems it solves, one per line"><textarea name="problems" rows={5} defaultValue={p.problems.join("\n")} className={areaClass} /></Field>
                      <Field label="Competitors, one per line"><textarea name="competitors" rows={3} defaultValue={p.competitors.join("\n")} className={areaClass} /></Field>
                      <Field label="Topic words, one per line"><textarea name="keywords" rows={4} defaultValue={p.keywords.join("\n")} className={areaClass} /></Field>
                    </div>
                  </details>
                  <h3 className="border-t border-line pt-4 text-[18px]">How replies sound</h3>
                  <Field label="In your words"><textarea name="notes" rows={3} defaultValue={p.notes} placeholder="Short. No exclamation marks." className={areaClass} /></Field>
                  <Field label="Comments you've written" hint="Paste 3 to 8, with --- on a line between them. This makes the biggest difference."><textarea name="voice" rows={6} maxLength={12000} defaultValue={voice} className={areaClass} /></Field>
                </ActionForm>
              </div>
            </Card>
          ) : null}
        </div>
        <div className="flex flex-col gap-6">
          <Card title="Communities" count={`${S.filter((s) => s.state === "approved").length} on`}>
            <p className="border-b border-line px-4 py-2.5 text-[13px] text-muted">No hides a community&apos;s threads. Yes also watches its newest posts, once Reddit&apos;s API is connected.</p>
            <ul className="divide-y divide-line">
              {fold(S, (s) => (
                <li key={s.name} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5">
                  <StateMark state={s.state} />
                  <div className="min-w-[10rem] flex-1">
                    <a href={`https://www.reddit.com/r/${s.name}/`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium hover:text-signal-ink">r/{s.name}<ArrowUpRight className="size-3.5 text-faint" /></a>
                    <p className="text-[13px] text-muted">{s.reason}</p>
                    {s.rules ? (
                      <details className="text-[13px]">
                        <summary className="cursor-pointer text-muted hover:text-ink">Rules</summary>
                        <p className="mt-1 whitespace-pre-wrap text-body">{s.rules}</p>
                      </details>
                    ) : null}
                  </div>
                  <span className={`font-mono text-[12px] ${s.missing ? "text-danger" : "text-faint"}`}>{s.missing ? "not found" : `${s.members ? `${Intl.NumberFormat("en", { notation: "compact" }).format(s.members)} members, ` : ""}${s.seen} on Google`}</span>
                  <Choice state={s.state} values={{ name: s.name }} action={setSubAction} what={`r/${s.name}`} />
                </li>
              ))}
              <li className="p-4">
                <ActionForm action={addSubAction} button="Add" variant="ghost" clear className={ADD}>
                  <input name="name" required aria-label="Community" placeholder="r/freelance" className={inputClass} />
                </ActionForm>
              </li>
            </ul>
          </Card>
          <Card title="Google searches" count={`${on} of ${MAX_SEARCHES}, about $${(on * PRICE * 30).toFixed(2)} a month`}>
            <p className="border-b border-line px-4 py-2.5 text-[13px] text-muted">These run every day, and are what brings threads in.</p>
            <ul className="divide-y divide-line">
              {fold(Q, (q) => (
                <li key={q.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5">
                  <StateMark state={q.state} />
                  <div className="min-w-[10rem] flex-1">
                    <p className="font-medium [overflow-wrap:anywhere]">{q.query}</p>
                    <p className="text-[13px] text-muted">{q.reason}</p>
                  </div>
                  <span className="font-mono text-[12px] text-faint">{q.threads} {q.threads === 1 ? "thread" : "threads"}</span>
                  <Choice state={q.state} values={{ id: String(q.id) }} action={setSearchAction} what={q.query} />
                </li>
              ))}
              <li className="p-4">
                <ActionForm action={addSearchAction} button="Add" variant="ghost" clear className={ADD}>
                  <input name="query" required maxLength={200} aria-label="Search" placeholder="best crm for freelancers reddit" className={inputClass} />
                </ActionForm>
              </li>
            </ul>
          </Card>
        </div>
      </div>
    </Page>
  );
}
