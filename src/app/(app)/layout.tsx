import { Alive, Nav } from "@/components/client";
import { Mark } from "@/components/ui";
import { signOut } from "../actions";
import { lastRun } from "@/lib/jobs";
import { getProduct } from "@/lib/store";

export const dynamic = "force-dynamic";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-dvh flex-col md:flex-row">
      <aside className="relative z-10 flex shrink-0 flex-col gap-2 border-b border-line bg-paper px-3 pt-2 pb-2 md:w-[220px] md:gap-3 md:border-r md:border-b-0 md:pt-0 md:pb-3">
        <div className="hidden items-center gap-2.5 md:plus-r md:-mx-3 md:flex md:h-[68px] md:border-b md:border-line md:px-4">
          <Mark />
          <span className="font-serif text-[20px] font-light">reddit-stuff</span>
        </div>
        <Nav />
        <div className="mt-auto hidden items-center justify-between gap-2 border-t border-line px-2 pt-3 md:-mx-3 md:flex md:px-4">
          <span className="truncate text-[13px] text-muted">{getProduct()?.name ?? "No product yet"}</span>
          <form action={signOut}>
            <button type="submit" className="text-[13px] whitespace-nowrap text-muted hover:text-ink">Sign out</button>
          </form>
        </div>
      </aside>
      <Alive working={lastRun()?.state === "working"} />
      <main className="min-h-0 min-w-0 flex-1">{children}</main>
    </div>
  );
}
