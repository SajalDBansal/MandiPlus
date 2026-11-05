"use client";
import { useShallow } from "zustand/react/shallow";
import Link from "next/link";
import { Sidebar } from "./sidebar";
import { MobileTabBar } from "./mobile-nav";
import { LogoMark } from "@/components/common/logo";
import { CommandSearch } from "./command-search";
import { AccountMenu } from "./account-menu";
import { NotificationBell } from "./notification-bell";
import { ThemeToggle } from "@/components/common/theme-toggle";
import { VoiceDock } from "@/components/voice/voice-dock";
import { AgentEffects } from "@/components/voice/agent-effects";
import { Skeleton } from "@/components/ui/skeleton";
import { useAppStore } from "@/stores/app-store";
import { useServerSession } from "./use-server-session";

function FirmChip() {
  const firm = useAppStore(useShallow((s) => ({ name: s.firm.name, short: s.firm.shortName, mandi: s.firm.mandi, fy: s.firm.financialYear })));
  return (
    <>
      {/* Phones / tablets: plain firm name next to the logo */}
      <span className="flex min-w-0 flex-1 flex-col sm:hidden">
        <span className="truncate text-sm leading-tight font-semibold">{firm.name}</span>
        <span className="truncate text-xs text-muted-foreground">{firm.mandi}</span>
      </span>
      {/* Desktop: chip */}
      <div className="hidden h-12 shrink-0 items-center gap-2.5 rounded-full bg-card pr-4 pl-2 xl:flex">
        <span className="flex size-8 items-center justify-center rounded-[10px] bg-ink text-[13px] font-bold text-ink-foreground">{firm.short}</span>
        <span className="flex flex-col">
          <span className="text-sm leading-tight font-semibold whitespace-nowrap">{firm.name}</span>
          <span className="text-xs whitespace-nowrap text-muted-foreground">{firm.mandi} · FY {firm.fy}</span>
        </span>
      </div>
    </>
  );
}

function PageSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-10 w-full max-w-72" />
      <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
        <Skeleton className="h-64" />
        <Skeleton className="h-64" />
        <Skeleton className="h-64" />
      </div>
      <Skeleton className="h-80" />
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const hydrated = useAppStore((s) => s.hydrated);
  useServerSession(); // restores the session (or goes to /login) and loads the firm's data

  return (
    <div className="min-h-dvh bg-shell lg:bg-background lg:p-5 2xl:p-6">
      <a href="#main" className="sr-only z-50 rounded-full bg-ink px-4 py-2 text-sm text-ink-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
        Skip to content
      </a>
      <div className="mx-auto flex max-w-[1520px] items-start gap-5 bg-shell lg:rounded-[32px] lg:p-5">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col gap-4 sm:gap-5">
          <header className="sticky top-0 z-30 -mb-1 flex items-center gap-2 border-b border-border/60 bg-shell/90 px-4 py-2.5 backdrop-blur-md sm:gap-3 sm:px-6 sm:py-3 lg:static lg:mb-0 lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
            <Link href="/dashboard" aria-label="MandiKhata home" className="shrink-0 lg:hidden">
              <LogoMark className="size-10 rounded-xl text-base" />
            </Link>
            <FirmChip />
            <CommandSearch />
            <div className="flex shrink-0 items-center gap-1.5 lg:rounded-full lg:bg-card lg:p-1">
              <ThemeToggle className="hidden lg:inline-flex" />
              <NotificationBell />
            </div>
            <AccountMenu />
          </header>
          <main id="main" tabIndex={-1} className="flex min-w-0 flex-col gap-4 px-4 pb-safe-nav outline-none sm:gap-5 sm:px-6 lg:px-0 lg:pb-0">
            {hydrated ? children : <PageSkeleton />}
          </main>
        </div>
      </div>
      {hydrated && <VoiceDock />}
      <MobileTabBar />
      <AgentEffects />
    </div>
  );
}
