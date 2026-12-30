import { all, one, run, tx } from "./db";

// What can be changed on the Settings page, kept in `meta`.
export type Settings = { hour: number; location: number; language: string; minScore: number; aiCap: number };
export const DEFAULTS: Settings = { hour: 7, location: 2840, language: "en", minScore: 70, aiCap: 3 };

export function settings(): Settings {
  const out: Settings = { ...DEFAULTS };
  for (const { key, value } of all<{ key: string; value: string }>("select key, value from meta where key like 'set:%'")) {
    const k = key.slice(4) as keyof Settings;
    if (k === "language") out.language = value;
    else if (k in out) out[k] = Number(value);
  }
  return out;
}

export function saveSettings(s: Settings) {
  tx(() => {
    for (const [k, v] of Object.entries(s)) setMeta(`set:${k}`, String(v));
  });
}

export const getMeta = (key: string) => one<{ value: string }>("select value from meta where key = ?", key)?.value ?? "";
export const setMeta = (key: string, value: string) => void run("insert into meta (key, value) values (?, ?) on conflict (key) do update set value = excluded.value", key, value);

/** Dollars spent in the last 24 hours, by kind ("ai", "search"), or in all. */
export function spent(kind: string, since = Date.now() - 86_400_000): number {
  return one<{ usd: number | null }>("select sum(usd) usd from spend where kind = ? and at > ?", kind, since)?.usd ?? 0;
}
export const addSpend = (kind: string, usd: number) => void run("insert into spend (at, kind, usd) values (?, ?, ?)", Date.now(), kind, usd);
