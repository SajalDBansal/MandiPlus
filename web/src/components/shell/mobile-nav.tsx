"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { LayoutGrid, MoreHorizontal, Plus, ReceiptText, Users } from "lucide-react";
import { NAV, isActive } from "@/lib/nav";
import { Sheet, SheetContent, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Logo } from "@/components/common/logo";
import { ThemeToggle } from "@/components/common/theme-toggle";
import { useAppStore } from "@/stores/app-store";
import { cn } from "@/lib/utils";

/** Full navigation list in a slide-over sheet (phones and tablets). */
function NavSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const pathname = usePathname();
  const firm = useAppStore(useShallow((s) => ({ name: s.firm.name, short: s.firm.shortName, mandi: s.firm.mandi, fy: s.firm.financialYear })));
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="w-[min(320px,86vw)] gap-0 overflow-y-auto p-0">
        <SheetTitle className="sr-only">Menu</SheetTitle>
        <SheetDescription className="sr-only">App navigation</SheetDescription>
        <div className="flex items-center justify-between gap-3 px-5 pt-5 pb-4">
          <Logo href="/dashboard" />
        </div>
        <div className="mx-4 mb-3 flex items-center gap-3 rounded-2xl bg-muted p-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-ink text-[13px] font-bold text-ink-foreground">{firm.short}</span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold">{firm.name}</span>
            <span className="block truncate text-xs text-muted-foreground">{firm.mandi} · FY {firm.fy}</span>
          </span>
        </div>
        <nav aria-label="All pages" className="flex flex-col gap-0.5 px-3 pb-3">
          {NAV.map((item) => {
            const Icon = item.icon;
            const active = isActive(item, pathname);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                onClick={() => onOpenChange(false)}
                className={cn(
                  "flex h-11 shrink-0 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors",
                  active ? "bg-ink text-ink-foreground" : "text-foreground/80 hover:bg-muted hover:text-foreground"
                )}
              >
                <Icon className="size-[18px]" aria-hidden />
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto flex items-center justify-between border-t border-border px-5 py-3 text-sm text-muted-foreground">
          Theme
          <ThemeToggle />
        </div>
      </SheetContent>
    </Sheet>
  );
}

const TABS = [
  { href: "/dashboard", label: "Home", icon: LayoutGrid },
  { href: "/bills", label: "Bills", icon: ReceiptText },
  { href: "/bills/new", label: "New bill", icon: Plus, primary: true },
  { href: "/parties", label: "Parties", icon: Users },
] as const;

/** Bottom tab bar for phones and tablets; "More" opens the full menu. */
export function MobileTabBar() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const tabActive = (href: string) => {
    const item = NAV.find((n) => n.href === href);
    return item ? isActive(item, pathname) : false;
  };
  const moreActive = !TABS.some((t) => tabActive(t.href));

  return (
    <>
      <nav
        aria-label="Primary"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md supports-[backdrop-filter]:bg-card/85 lg:hidden"
      >
        <ul className="mx-auto grid h-16 max-w-xl grid-cols-5 items-center px-2">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = tabActive(t.href);
            if ("primary" in t && t.primary) {
              return (
                <li key={t.href} className="flex justify-center">
                  <Link
                    href={t.href}
                    aria-label={t.label}
                    aria-current={active ? "page" : undefined}
                    className="flex size-12 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-md shadow-primary/25 transition-transform active:scale-95"
                  >
                    <Icon className="size-6" aria-hidden />
                  </Link>
                </li>
              );
            }
            return (
              <li key={t.href}>
                <Link
                  href={t.href}
                  aria-current={active ? "page" : undefined}
                  className={cn("flex h-14 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-medium transition-colors", active ? "text-foreground" : "text-muted-foreground hover:text-foreground")}
                >
                  <span className={cn("flex h-7 w-12 items-center justify-center rounded-full transition-colors", active && "bg-ink text-ink-foreground")}>
                    <Icon className="size-[18px]" aria-hidden />
                  </span>
                  {t.label}
                </Link>
              </li>
            );
          })}
          <li>
            <button
              type="button"
              onClick={() => setOpen(true)}
              aria-haspopup="dialog"
              aria-expanded={open}
              className={cn("flex h-14 w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-medium transition-colors", moreActive ? "text-foreground" : "text-muted-foreground hover:text-foreground")}
            >
              <span className={cn("flex h-7 w-12 items-center justify-center rounded-full transition-colors", moreActive && "bg-ink text-ink-foreground")}>
                <MoreHorizontal className="size-[18px]" aria-hidden />
              </span>
              More
            </button>
          </li>
        </ul>
      </nav>
      <NavSheet open={open} onOpenChange={setOpen} />
    </>
  );
}
