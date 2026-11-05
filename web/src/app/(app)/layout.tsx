import { Suspense } from "react";
import { AppShell } from "@/components/shell/app-shell";

function ShellFallback() {
  return (
    <div className="flex min-h-dvh gap-5 bg-shell p-4 sm:p-6 lg:bg-background lg:p-5" aria-busy="true" aria-label="Loading">
      <div className="hidden w-[68px] shrink-0 rounded-[34px] bg-card lg:block" />
      <div className="flex min-w-0 flex-1 flex-col gap-5">
        <div className="h-12 rounded-full bg-card" />
        <div className="h-64 animate-pulse rounded-[28px] bg-card" />
        <div className="h-80 animate-pulse rounded-[28px] bg-card" />
      </div>
    </div>
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<ShellFallback />}>
      <AppShell>{children}</AppShell>
    </Suspense>
  );
}
