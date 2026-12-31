import Link from "next/link";

// The parts of Xcalibruh's ui.tsx this app needs, with the same looks: flat ruled pages, serif titles, ink pills that
// turn blue, square state marks with mono words, meters made of blocks.

export function Mark({ className = "size-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" shapeRendering="crispEdges" aria-hidden="true" className={className}>
      <path fill="var(--blue)" d="M4 4h24v18H14v6h-4v-6H4z" />
      <path fill="#fff" d="M10 11h4v4h-4zM18 11h4v4h-4z" />
    </svg>
  );
}

export function Page({ title, count, tabs, actions, children }: { title: string; count?: number; tabs?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex h-full min-h-0 flex-col bg-paper">
      <header className="relative z-[5] flex min-h-14 shrink-0 flex-wrap items-center gap-x-6 gap-y-1.5 border-b border-line bg-paper px-4 py-2 md:min-h-[68px] md:px-6">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-[27px] leading-[1.25]">{title}</h1>
          {count != null ? <span className="font-mono text-[13px] text-faint">{count}</span> : null}
        </div>
        {tabs}
        {actions ? <div className="ml-auto flex flex-wrap items-center justify-end gap-2">{actions}</div> : null}
      </header>
      <div className="min-h-0 flex-1 overflow-auto p-4 md:p-6">{children}</div>
    </div>
  );
}

export function Tabs({ label, tabs }: { label: string; tabs: { href: string; label: string; count?: number; on: boolean }[] }) {
  return (
    <nav aria-label={label} className="flex max-w-full min-w-0 items-center gap-5 overflow-x-auto [scrollbar-width:none] md:-my-2">
      {tabs.map((t) => (
        <Link key={t.href} href={t.href} aria-current={t.on ? "page" : undefined} className={`relative inline-flex h-9 shrink-0 items-center gap-1.5 text-[14px] whitespace-nowrap md:h-[67px] ${t.on ? "dash-b text-ink" : "text-muted hover:text-ink"}`}>
          {t.label}
          {t.count != null ? <span className="font-mono text-[12px] text-faint">{t.count}</span> : null}
        </Link>
      ))}
    </nav>
  );
}

export function Card({ title, count, actions, children, className = "" }: { title?: string; count?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`overflow-hidden rounded-lg bg-panel shadow-card ${className}`}>
      {title ? (
        <div className="flex min-h-12 flex-wrap items-center gap-x-2 gap-y-1 border-b border-line px-4 py-2">
          <h2 className="text-[18px]">{title}</h2>
          {count != null ? <span className="font-mono text-[12px] text-faint">{count}</span> : null}
          {actions ? <div className="ml-auto flex flex-wrap items-center gap-1.5">{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

type Variant = "primary" | "ghost" | "plain";
type Size = "sm" | "md";
export function buttonLook(variant: Variant = "primary", size: Size = "md") {
  const look = { primary: "bg-brand text-white hover:bg-brand-hover", ghost: "bg-panel text-ink shadow-outline hover:shadow-pill", plain: "text-body hover:bg-hover hover:text-ink" }[variant];
  const box = { sm: "h-[30px] px-3.5 text-[13px] [&_svg]:size-3.5", md: "h-9 px-[18px] text-[14px] [&_svg]:size-4" }[size];
  return `relative inline-flex shrink-0 items-center justify-center gap-2 rounded-full leading-none whitespace-nowrap transition-[background-color,box-shadow,color,opacity,scale] duration-[var(--duration-fast)] active:scale-[0.97] aria-disabled:active:scale-100 disabled:pointer-events-none disabled:opacity-45 pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-2 pointer-coarse:after:content-[''] ${box} ${look}`;
}

export type Tone = "gray" | "blue" | "green" | "amber" | "red";
const TONES: Record<Tone, string> = { gray: "bg-tone-gray", blue: "bg-tone-blue", green: "bg-tone-green", amber: "bg-tone-amber", red: "bg-tone-red" };
export function Badge({ children, tone }: { children: React.ReactNode; tone?: Tone }) {
  return (
    <span className="inline-flex h-[22px] w-fit shrink-0 items-center gap-2 bg-shell-deep px-2 font-mono text-[12px] leading-none tracking-normal whitespace-nowrap text-ink">
      {tone ? <span className={`size-[7px] ${TONES[tone]}`} /> : null}
      {children}
    </span>
  );
}

export function Meter({ value, label, className = "" }: { value: number; label: string; className?: string }) {
  return <span role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)} className={`blocks ${className}`} style={{ "--on": value } as React.CSSProperties} />;
}

export function Note({ tone = "red", children, action }: { tone?: "red" | "green" | "amber"; children: React.ReactNode; action?: React.ReactNode }) {
  const look = { red: "bg-danger-soft text-danger shadow-[inset_3px_0_0_var(--red-9)]", green: "bg-success-soft text-success shadow-[inset_3px_0_0_var(--green-9)]", amber: "bg-warning-soft text-warning shadow-[inset_3px_0_0_var(--orange-9)]" }[tone];
  return (
    <div role={tone === "red" ? "alert" : "status"} className={`flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md px-3.5 py-2.5 text-[14px] ${look}`}>
      <p className="min-w-[12rem] flex-1 [overflow-wrap:anywhere]">{children}</p>
      {action}
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="flex min-h-[50vh] flex-col items-center justify-center px-6 py-10 text-center">
      <span aria-hidden="true" className="px-soft mb-5 h-16 w-44 shadow-[inset_0_0_0_1px_var(--border-strong)]" />
      <h2 className="text-[21px]">{title}</h2>
      {children ? <div className="mt-1 max-w-sm text-[14px] text-balance text-muted">{children}</div> : null}
      {action ? <div className="mt-5 flex flex-wrap justify-center gap-2">{action}</div> : null}
    </section>
  );
}

export const inputClass = "h-9 w-full rounded-md bg-panel px-3 text-[14px] text-ink shadow-input outline-none transition-shadow placeholder:text-faint hover:shadow-input-hover focus:shadow-focus";
export const areaClass = "field-sizing-content max-h-[50vh] w-full rounded-md bg-panel px-3 py-2 text-[14px] text-ink shadow-input outline-none transition-shadow placeholder:text-faint hover:shadow-input-hover focus:shadow-focus";

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[13px] text-muted">{label}</span>
      {children}
      {hint ? <span className="text-[12px] text-faint">{hint}</span> : null}
    </label>
  );
}

export function ago(at: number, now = Date.now()) {
  const m = Math.max(0, Math.round((now - at) / 60_000));
  // After a week, a date says more than "340d ago"
  if (m >= 7 * 1440) return new Date(at).toLocaleDateString("en", { day: "numeric", month: "short", ...(new Date(at).getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" }) });
  return m < 1 ? "just now" : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
}
