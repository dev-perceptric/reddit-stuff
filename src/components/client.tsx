"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import { Check, Copy, MessagesSquare, Reply, Settings, SlidersHorizontal } from "lucide-react";
import { buttonLook, Note } from "./ui";

export type Done = { ok?: string; error?: string } | null;
type Action = (prev: Done, form: FormData) => Promise<Done>;

function Loader() {
  return (
    <span className="loader" style={{ "--l": "4px" } as React.CSSProperties} aria-hidden="true">
      <i /><i /><i /><i />
    </span>
  );
}

function Press({ variant, size, children, label }: { variant?: "primary" | "ghost" | "plain"; size?: "sm" | "md"; children: React.ReactNode; label?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} aria-label={label} className={buttonLook(variant, size)}>
      {pending ? <Loader /> : null}
      {children}
    </button>
  );
}

/** A form that says what happened. `button` is its one action. */
export function ActionForm({ action, button, variant, size, children, className = "flex flex-col gap-4", note = "below" }: { action: Action; button: string; variant?: "primary" | "ghost" | "plain"; size?: "sm" | "md"; children?: React.ReactNode; className?: string; note?: "below" | "above" }) {
  const [state, send] = useActionState(action, null);
  const said = state?.error ? <Note>{state.error}</Note> : state?.ok ? <Note tone="green">{state.ok}</Note> : null;
  return (
    <form action={send} className={className}>
      {note === "above" ? said : null}
      {children}
      <div>
        <Press variant={variant} size={size}>{button}</Press>
      </div>
      {note === "below" ? said : null}
    </form>
  );
}

/** One button that runs an action with fixed values. An error shows beside it. */
export function ActionButton({ action, values = {}, children, variant = "ghost", size = "sm", label }: { action: Action; values?: Record<string, string>; children: React.ReactNode; variant?: "primary" | "ghost" | "plain"; size?: "sm" | "md"; label?: string }) {
  const [state, send] = useActionState(action, null);
  return (
    <form action={send} className="inline-flex flex-wrap items-center gap-2">
      {Object.entries(values).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      {state?.error ? <span role="alert" className="text-[13px] text-danger">{state.error}</span> : state?.ok ? <span role="status" className="text-[13px] text-success">{state.ok}</span> : null}
      <Press variant={variant} size={size} label={label}>{children}</Press>
    </form>
  );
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
    <nav aria-label="Main" className="flex gap-1 overflow-x-auto md:flex-col md:gap-0.5">
      {ITEMS.map((i) => {
        const on = path === i.href;
        return (
          <Link key={i.href} href={i.href} aria-current={on ? "page" : undefined} className={`group flex h-11 shrink-0 items-center gap-3 rounded-md px-2 text-[14px] md:h-[38px] ${on ? "text-ink" : "text-muted hover:text-ink"}`}>
            <span className={`flex size-[26px] items-center justify-center rounded-[3px] [&_svg]:size-[15px] ${on ? "px-fill text-white" : "bg-panel text-muted shadow-chip group-hover:text-ink"}`}>{i.icon}</span>
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Looks again every few seconds while a run is going. */
export function Refresh({ every = 5000 }: { every?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === "visible" && router.refresh(), every);
    return () => clearInterval(t);
  }, [router, every]);
  return null;
}

export function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={buttonLook("ghost", "sm")}
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? <Check /> : <Copy />}
      {done ? "Copied" : "Copy"}
    </button>
  );
}
