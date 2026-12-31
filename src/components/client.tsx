"use client";

import Link from "next/link";
import { unstable_rethrow, usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Toaster as Sonner, toast } from "sonner";
import { Check, Copy, MessagesSquare, Reply, RotateCw, Settings, SlidersHorizontal } from "lucide-react";
import { buttonLook, Note } from "./ui";

/** `retry`: the same thing may work in a moment. `fix`: it won't until something in Settings changes. */
export type Done = { ok?: string; error?: string; retry?: boolean; fix?: "settings" } | null;
type Action = (prev: Done, form: FormData) => Promise<Done>;
type Look = { variant?: "primary" | "ghost" | "plain"; size?: "sm" | "md" };

const DOWN = "The app isn't answering. If you closed its terminal, run npm start again.";

/** Runs a server action. A dead connection comes back as an error like any other, never as a broken page. */
async function call(action: Action, form: FormData): Promise<Done> {
  try {
    return await action(null, form);
  } catch (e) {
    unstable_rethrow(e);
    // This tab was open while the app was rebuilt, so its buttons point at code that's gone
    if (/server action/i.test(String((e as Error)?.message))) {
      location.reload();
      return null;
    }
    return { error: DOWN, retry: true };
  }
}

function Loader() {
  return (
    <span className="loader" style={{ "--l": "4px" } as React.CSSProperties} aria-hidden="true">
      <i /><i /><i /><i />
    </span>
  );
}

/** Keeps its width while it works, so nothing beside it moves. */
export function Button({ pending, children, variant, size, ...rest }: Look & { pending?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...rest} aria-disabled={pending || undefined} aria-busy={pending || undefined} onClick={pending ? (e) => e.preventDefault() : rest.onClick} className={`${buttonLook(variant, size)} ${pending ? "cursor-default!" : ""}`}>
      <span className={`inline-flex items-center gap-2 ${pending ? "invisible" : ""}`}>{children}</span>
      {pending ? <span className="absolute inset-0 flex items-center justify-center"><Loader /><span className="sr-only">Working</span></span> : null}
    </button>
  );
}

/** A form that keeps what was typed when something goes wrong, says what it was, and offers the way out. */
export function ActionForm({ action, button, busy, variant, size, children, className = "flex flex-col gap-4", clear, guard }: Look & { action: Action; button: string; busy?: string; children?: React.ReactNode; className?: string; clear?: boolean; guard?: boolean }) {
  const [pending, start] = useTransition();
  const [bad, setBad] = useState<Done>(null);
  const [dirty, setDirty] = useState(false);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (!dirty || !guard) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", stay);
    return () => removeEventListener("beforeunload", stay);
  }, [dirty, guard]);

  const submit = () => {
    const f = form.current;
    if (pending || !f?.reportValidity()) return;
    const data = new FormData(f);
    start(async () => {
      const r = await call(action, data);
      setBad(r?.error ? r : null);
      if (r?.error) return;
      setDirty(false);
      if (clear) f.reset();
      if (r?.ok) toast.success(r.ok);
    });
  };
  return (
    <form ref={form} className={className} onInput={() => setDirty(true)} onSubmit={(e) => { e.preventDefault(); submit(); }}>
      {children}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant={variant} size={size} pending={pending}>{button}</Button>
        {pending && busy ? <span role="status" className="text-[13px] text-muted">{busy}</span> : guard && dirty && !pending ? <span className="text-[13px] text-muted">Not saved yet</span> : null}
      </div>
      {bad?.error ? (
        <div className="w-full">
          <Note action={bad.retry ? <Button size="sm" variant="ghost" onClick={submit}><RotateCw />Try again</Button> : bad.fix ? <Link href="/settings" className={buttonLook("ghost", "sm")}>Open Settings</Link> : null}>{bad.error}</Note>
        </div>
      ) : null}
    </form>
  );
}

/** One button for an action with fixed values. `undo` puts a way back in the message, `sure` asks for a second press. */
export function ActionButton({ action, values, children, variant = "ghost", size = "sm", label, undo, sure, said }: Look & { action: Action; values?: Record<string, string>; children: React.ReactNode; label?: string; undo?: Record<string, string>; sure?: string; said?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [asked, setAsked] = useState(false);

  useEffect(() => {
    if (!asked) return;
    const t = setTimeout(() => setAsked(false), 4000);
    return () => clearTimeout(t);
  }, [asked]);

  const send = useCallback(
    function go(v: Record<string, string> | undefined, back?: Record<string, string>) {
      const form = new FormData();
      for (const [k, x] of Object.entries(v ?? {})) form.set(k, x);
      start(async () => {
        const r = await call(action, form);
        if (r?.error) toast.error(r.error, { duration: 10_000, action: r.retry ? { label: "Try again", onClick: () => go(v, back) } : r.fix ? { label: "Open Settings", onClick: () => router.push("/settings") } : undefined });
        else if (r?.ok || said) toast.success(r?.ok ?? (v === values ? said : "Undone."), back ? { action: { label: "Undo", onClick: () => go(back) } } : undefined);
      });
    },
    [action, router, said, values],
  );

  return (
    <Button variant={variant} size={size} aria-label={asked ? undefined : label} pending={pending} onClick={() => (sure && !asked ? setAsked(true) : (setAsked(false), send(values, undo)))}>
      {asked ? sure : children}
    </Button>
  );
}

export function Toaster() {
  return (
    <Sonner
      position="bottom-right"
      icons={{ success: <span className="block size-[9px] bg-tone-green" />, error: <span className="block size-[9px] bg-tone-red" /> }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast: "flex w-[356px] max-w-full items-center gap-3 rounded-lg bg-panel px-4 py-3 text-[14px] text-ink shadow-menu font-sans",
          content: "min-w-0 flex-1 [overflow-wrap:anywhere]",
          icon: "shrink-0",
          actionButton: `${buttonLook("ghost", "sm")} ml-auto`,
        },
      }}
    />
  );
}

/**
 * Notices when the app stops and when it's back, so a page never sits there looking alive, and looks again every few
 * seconds while a search is going.
 */
export function Alive({ working }: { working: boolean }) {
  const router = useRouter();
  useEffect(() => {
    let down = false;
    const look = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        await fetch("/icon.svg", { cache: "no-store", signal: AbortSignal.timeout(4000) });
        if (down) toast.success("The app is back.", { id: "down", duration: 3000 });
        if (down || working) router.refresh();
        down = false;
      } catch {
        if (!down) toast.error(DOWN, { id: "down", duration: Infinity });
        down = true;
      }
    };
    const t = setInterval(look, working ? 5000 : 15_000);
    return () => clearInterval(t);
  }, [router, working]);
  return null;
}

const ITEMS = [
  { href: "/", label: "Threads", icon: <MessagesSquare /> },
  { href: "/replies", label: "Replies", icon: <Reply /> },
  { href: "/setup", label: "Setup", icon: <SlidersHorizontal /> },
  { href: "/settings", label: "Settings", icon: <Settings /> },
];

export function Nav() {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="grid grid-cols-4 gap-1 md:flex md:flex-col md:gap-0.5">
      {ITEMS.map((i) => {
        const on = path === i.href;
        return (
          <Link key={i.href} href={i.href} aria-current={on ? "page" : undefined} className={`group flex h-12 flex-col items-center justify-center gap-1 rounded-md text-[12px] md:h-[38px] md:flex-row md:justify-start md:gap-3 md:px-2 md:text-[14px] ${on ? "text-ink" : "text-muted hover:text-ink"}`}>
            <span className={`flex size-[26px] shrink-0 items-center justify-center rounded-[3px] [&_svg]:size-[15px] ${on ? "bg-signal text-white" : "bg-panel text-muted shadow-chip group-hover:text-ink"}`}>{i.icon}</span>
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function CopyButton({ text, children = "Copy" }: { text: string; children?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          return void toast.error("Chrome didn't allow copying. Click the page once, then try again.");
        }
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {/* Both labels take up room, so the button doesn't change size */}
      <span className="grid [&>span]:col-start-1 [&>span]:row-start-1 [&>span]:inline-flex [&>span]:items-center [&>span]:gap-2">
        <span className={done ? "invisible" : ""}><Copy />{children}</span>
        <span className={done ? "" : "invisible"} aria-live="polite"><Check />Copied</span>
      </span>
    </Button>
  );
}
