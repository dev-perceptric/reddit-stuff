import { ArrowUpRight } from "lucide-react";
import { ActionButton, ActionForm } from "@/components/client";
import { ago, Badge, buttonLook, Card, Empty, inputClass, Page } from "@/components/ui";
import { linkAction, signupsAction, unpostAction } from "../../actions";
import { env } from "@/lib/env";
import { DAILY_LIMIT, DAY } from "@/lib/rules";
import { replies } from "@/lib/store";

/** A request-time read, kept out of the component so rendering stays pure. */
const load = () => ({ list: replies(), now: Date.now(), checks: !!env.reddit() });

export default function Replies() {
  const { list, now, checks } = load();
  const stats = [
    { label: "In the last 24 hours", value: `${list.filter((r) => r.posted_at > now - DAY).length} of ${DAILY_LIMIT}` },
    { label: "Posted", value: list.length },
    { label: "Taken down", value: list.filter((r) => r.state === "removed").length },
    { label: "Signups", value: list.reduce((a, r) => a + r.signups, 0) },
  ];
  return (
    <Page title="Replies">
      <div className="mx-auto flex max-w-5xl flex-col gap-6">
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-line shadow-card lg:grid-cols-4">
          {stats.map((s) => (
            <div key={s.label} className="flex flex-col gap-1.5 bg-panel px-5 py-4">
              <span className="text-[13px] text-muted">{s.label}</span>
              <span className="font-serif text-[38px] leading-[1.1] font-light tracking-[-0.02em]">{s.value}</span>
            </div>
          ))}
        </div>
        {list.length ? (
          <Card>
            <ul className="divide-y divide-line">
              {list.map((r) => (
                <li key={r.id} className="flex flex-col gap-3 px-4 py-4">
                  <div className="flex flex-wrap items-start gap-3">
                    <div className="min-w-[14rem] flex-1">
                      <h2 className="font-sans text-[15px] leading-snug font-medium tracking-normal">{r.title}</h2>
                      <p className="mt-1.5 max-w-[65ch] text-[14px] whitespace-pre-wrap text-body [overflow-wrap:anywhere]">{r.body}</p>
                    </div>
                    <a href={r.url || r.thread_url} target="_blank" rel="noreferrer" className={buttonLook("ghost", "sm")}>Open<ArrowUpRight /></a>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    {/* Only Reddit's API can tell whether a reply is still up */}
                    {checks || r.state === "removed" ? <Badge tone={r.state === "removed" ? "red" : r.checked_at ? "green" : "gray"}>{r.state === "removed" ? "removed" : r.checked_at ? "live" : "not checked yet"}</Badge> : null}
                    <span className="font-mono text-[12px] text-muted">r/{r.sub}</span>
                    <span className="font-mono text-[12px] text-faint">{ago(r.posted_at, now)}</span>
                    <div className="ml-auto flex flex-wrap items-center gap-3">
                      {r.url ? null : (
                        <ActionForm action={linkAction} button="Save link" variant="ghost" size="sm" className="flex flex-wrap items-center gap-2">
                          <input type="hidden" name="thread" value={r.thread_id} />
                          <input name="url" aria-label="Link to your comment" placeholder="Link to your comment" className={`${inputClass} w-56!`} />
                        </ActionForm>
                      )}
                      <ActionForm action={signupsAction} button="Save" variant="ghost" size="sm" className="flex flex-wrap items-center gap-2">
                        <input type="hidden" name="id" value={r.id} />
                        <label htmlFor={`s${r.id}`} className="text-[13px] text-muted">Signups</label>
                        <input id={`s${r.id}`} name="signups" type="number" min={0} defaultValue={r.signups} className={`${inputClass} w-20!`} />
                      </ActionForm>
                      <ActionButton action={unpostAction} variant="plain" values={{ id: String(r.id) }} sure="Remove it?" said="Removed. The thread is back in Threads.">Not posted</ActionButton>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        ) : (
          <Empty title="No replies yet">They show up here once you post one with the extension.</Empty>
        )}
      </div>
    </Page>
  );
}
