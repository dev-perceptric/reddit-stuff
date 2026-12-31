import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { env } from "./env";

// One SQLite file. Each entry in STEPS runs once, in order. Never edit one that has shipped: add another.
const STEPS = [
  `
  create table meta (key text primary key, value text not null) strict;
  create table product (
    id integer primary key check (id = 1), url text not null, name text not null, summary text not null, audience text not null,
    problems text not null, competitors text not null, keywords text not null, relation text not null, notes text not null default '', updated_at integer not null
  ) strict;
  create table subreddits (
    name text primary key collate nocase, state text not null check (state in ('suggested','approved','rejected')), source text not null,
    reason text not null default '', rules text not null default '', members integer, missing integer not null default 0, checked_at integer, fresh_at integer, created_at integer not null
  ) strict;
  create table searches (
    id integer primary key, query text not null unique collate nocase, state text not null check (state in ('suggested','approved','rejected')),
    reason text not null default '', created_at integer not null
  ) strict;
  create table runs (
    id integer primary key, day text not null, kind text not null check (kind in ('daily','manual')), state text not null check (state in ('working','done','failed')),
    note text not null default '', found integer not null default 0, fresh integer not null default 0, started_at integer not null, finished_at integer
  ) strict;
  create unique index one_daily on runs (day) where kind = 'daily';
  create unique index one_working on runs (state) where state = 'working';
  create table tasks (
    id integer primary key, run_id integer not null references runs on delete cascade, search_id integer not null references searches on delete cascade,
    remote_id text, state text not null check (state in ('sending','waiting','done','failed')), error text not null default '', sent_at integer not null
  ) strict;
  create table threads (
    id text primary key, sub text not null collate nocase, url text not null, title text not null, snippet text not null default '',
    body text not null default '', comments text not null default '[]', state text not null default 'open' check (state in ('open','skipped','replied','closed')),
    why text not null default '', score integer, intent text not null default '', reason text not null default '', read_from text not null default 'google',
    scored_hash text not null default '', tries integer not null default 0, source text not null default 'google', first_seen integer not null, last_seen integer not null
  ) strict;
  create index threads_open on threads (state, score);
  create table hits (
    thread_id text not null references threads on delete cascade, search_id integer not null references searches on delete cascade,
    day text not null, rank integer not null, primary key (thread_id, search_id)
  ) strict;
  create table drafts (
    id integer primary key, thread_id text not null references threads on delete cascade, action text not null, body text not null, reason text not null, created_at integer not null
  ) strict;
  create table replies (
    id integer primary key, thread_id text not null unique references threads, sub text not null collate nocase, body text not null, url text not null default '',
    state text not null default 'live' check (state in ('live','removed')), signups integer not null default 0, posted_at integer not null, checked_at integer
  ) strict;
  create table spend (id integer primary key, at integer not null, kind text not null, usd real not null) strict;
  create index spend_at on spend (at);
  `,
  // When the post was written, if Google or Reddit said
  `alter table threads add column made_at integer;`,
];

type Kept = { db?: DatabaseSync; at?: string };
const kept = ((globalThis as { __rs?: Kept }).__rs ??= {});

export function db(): DatabaseSync {
  const dir = env.dataDir();
  if (kept.db && kept.at === dir) return kept.db;
  if (dir !== ":memory:") mkdirSync(dir, { recursive: true });
  const d = new DatabaseSync(dir === ":memory:" ? dir : join(/* turbopackIgnore: true */ dir, "reddit-stuff.db"));
  d.exec("pragma journal_mode = wal; pragma foreign_keys = on; pragma busy_timeout = 5000;");
  const at = (d.prepare("pragma user_version").get() as { user_version: number }).user_version;
  for (let i = at; i < STEPS.length; i++) d.exec(`begin immediate; ${STEPS[i]} pragma user_version = ${i + 1}; commit;`);
  kept.db = d;
  kept.at = dir;
  return d;
}

export const all = <T>(sql: string, ...args: SQLInputValue[]) => db().prepare(sql).all(...args).map((r) => ({ ...r })) as T[];
export const one = <T>(sql: string, ...args: SQLInputValue[]) => all<T>(sql, ...args)[0] as T | undefined;
export const run = (sql: string, ...args: SQLInputValue[]) => db().prepare(sql).run(...args);

/** Everything in `fn` is saved, or none of it. `fn` can't wait for anything. */
export function tx<T>(fn: () => T): T {
  db().exec("begin immediate");
  try {
    const out = fn();
    db().exec("commit");
    return out;
  } catch (e) {
    db().exec("rollback");
    throw e;
  }
}
