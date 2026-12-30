import { ActionButton, ActionForm, CopyButton } from "@/components/client";
import { ago, Badge, Card, Field, inputClass, Note, Page } from "@/components/ui";
import { settingsAction, testAction } from "../../actions";
import { all } from "@/lib/db";
import { env } from "@/lib/env";
import type { Run } from "@/lib/jobs";
import { getMeta, settings, spent } from "@/lib/settings";

const load = () => ({ s: settings(), month: Date.now() - 30 * 86_400_000, runs: all<Run>("select * from runs order by id desc limit 10") });

export default function Settings() {
  const { s, month, runs } = load();
  const redditError = getMeta("reddit:error");
  const links = [
    { id: "claude", name: "Claude", on: env.claude(), what: "Suggests places, scores threads, writes drafts", keys: "ANTHROPIC_API_KEY", site: "https://platform.claude.com/settings/keys" },
    { id: "dfs", name: "DataForSEO", on: !!env.dfs(), what: "Searches Google every day", keys: "DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD", site: "https://app.dataforseo.com/api-access" },
    { id: "reddit", name: "Reddit API", on: !!env.reddit(), what: "Optional: posts from the last hours, community rules, removed replies. Needs Reddit's approval", keys: "REDDIT_CLIENT_ID, REDDIT_CLIENT_SECRET and REDDIT_USERNAME", site: "https://support.reddithelp.com/hc/en-us/requests/new" },
  ];
  return (
    <Page title="Settings">
      <div className="mx-auto flex max-w-3xl flex-col gap-6">
        <Card title="Connections">
          <ul className="divide-y divide-line">
            {links.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                <div className="min-w-[14rem] flex-1">
                  <div className="flex items-center gap-2.5"><span className="font-medium">{l.name}</span><Badge tone={l.on ? "green" : "gray"}>{l.on ? "key added" : "no key"}</Badge></div>
                  <p className="mt-0.5 text-[13px] text-muted">{l.what}.</p>
                  {l.on ? null : <p className="mt-0.5 text-[13px] text-muted">Add <code className="text-[12px] text-ink">{l.keys}</code> to .env.local, then restart. <a href={l.site} target="_blank" rel="noreferrer" className="text-signal-ink underline underline-offset-2">Get it</a></p>}
                </div>
                {l.on ? <ActionButton action={testAction} values={{ what: l.id }}>Test</ActionButton> : null}
              </li>
            ))}
            <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
              <div className="min-w-[14rem] flex-1">
                <span className="font-medium">Chrome extension</span>
                <p className="mt-0.5 text-[13px] text-muted">In chrome://extensions, turn on Developer mode, choose Load unpacked and pick the extension folder. Then paste this token in it.</p>
              </div>
              {env.extensionToken() ? <CopyButton text={env.extensionToken()} /> : <Badge>run npm run setup</Badge>}
            </li>
          </ul>
        </Card>
        {env.reddit() && redditError ? <Note tone="amber">Reddit API: {redditError}</Note> : null}
        <Card title="Daily search">
          <div className="p-4">
            <ActionForm key={JSON.stringify(s)} action={settingsAction} button="Save">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Starts at (hour, 0 to 23)"><input name="hour" type="number" min={0} max={23} defaultValue={s.hour} className={inputClass} /></Field>
                <Field label="Show threads from this score"><input name="minScore" type="number" min={0} max={100} defaultValue={s.minScore} className={inputClass} /></Field>
                <Field label="Google country (2840 is the US)"><input name="location" type="number" defaultValue={s.location} className={inputClass} /></Field>
                <Field label="Google language"><input name="language" defaultValue={s.language} className={inputClass} /></Field>
                <Field label="Most to spend on AI in 24 hours, in dollars"><input name="aiCap" type="number" step="0.1" min={0.1} defaultValue={s.aiCap} className={inputClass} /></Field>
              </div>
            </ActionForm>
          </div>
        </Card>
        <Card title="Spend" count="last 30 days, estimated">
          <div className="grid grid-cols-2 gap-px bg-line">
            {[["AI", spent("ai", month)], ["Google searches", spent("search", month)]].map(([k, v]) => (
              <div key={k} className="bg-panel px-5 py-4">
                <span className="text-[13px] text-muted">{k}</span>
                <span className="block font-serif text-[30px] font-light">${Number(v).toFixed(2)}</span>
              </div>
            ))}
          </div>
        </Card>
        {runs.length ? (
          <Card title="Last searches">
            <ul className="divide-y divide-line">
              {runs.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
                  <Badge tone={r.state === "done" ? "green" : r.state === "failed" ? "red" : "blue"}>{r.state}</Badge>
                  <span>{r.kind === "daily" ? "Daily" : "By hand"}</span>
                  <span className="font-mono text-[12px] text-faint">{ago(r.started_at)}</span>
                  <span className="ml-auto font-mono text-[12px] text-muted">{r.found} found, {r.fresh} new</span>
                  {r.note ? <p className="w-full text-[13px] text-muted">{r.note}</p> : null}
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
      </div>
    </Page>
  );
}
