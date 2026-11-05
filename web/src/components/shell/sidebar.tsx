"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, ChevronUp } from "lucide-react";
import { NAV, isActive } from "@/lib/nav";
import { LogoMark } from "@/components/common/logo";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/** Scroll to the previous / next [data-section] on the current page. */
export function jumpSection(dir: 1 | -1) {
  const sections = Array.from(document.querySelectorAll<HTMLElement>("[data-section]"));
  if (!sections.length) return window.scrollTo({ top: dir > 0 ? document.body.scrollHeight : 0, behavior: "smooth" });
  const y = window.scrollY + 40;
  const tops = sections.map((s) => s.getBoundingClientRect().top + window.scrollY);
  let target: number | undefined;
  if (dir > 0) target = tops.find((t) => t > y + 4);
  else target = [...tops].reverse().find((t) => t < y - 4);
  window.scrollTo({ top: target !== undefined ? Math.max(0, target - 24) : dir > 0 ? document.body.scrollHeight : 0, behavior: "smooth" });
}

export function Sidebar() {
  const pathname = usePathname();
  return (
    <nav aria-label="App navigation" className="sticky top-6 hidden max-h-[calc(100dvh-48px)] w-[72px] shrink-0 flex-col items-center gap-1.5 overflow-y-auto rounded-[36px] bg-card py-3.5 no-scrollbar lg:flex">
      <Link href="/dashboard" aria-label="MandiKhata home" className="mb-1">
        <LogoMark className="size-10" />
      </Link>
      <SectionButton dir={-1} />
      <div className="my-1 h-px w-7 bg-border" />
      {NAV.map((item) => {
        const active = isActive(item, pathname);
        const Icon = item.icon;
        return (
          <Tooltip key={item.href}>
            <TooltipTrigger asChild>
              <Link
                href={item.href}
                aria-label={item.label}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex size-11 shrink-0 items-center justify-center rounded-full transition-colors",
                  active ? "bg-ink text-ink-foreground" : "text-foreground/70 hover:bg-muted hover:text-foreground"
                )}
              >
                <Icon className="size-[18px]" />
              </Link>
            </TooltipTrigger>
            <TooltipContent side="right">{item.label}</TooltipContent>
          </Tooltip>
        );
      })}
      <div className="my-1 h-px w-7 bg-border" />
      <SectionButton dir={1} />
    </nav>
  );
}

function SectionButton({ dir }: { dir: 1 | -1 }) {
  const Icon = dir < 0 ? ChevronUp : ChevronDown;
  const label = dir < 0 ? "Previous section" : "Next section";
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" aria-label={label} onClick={() => jumpSection(dir)} className="flex h-8 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-muted text-muted-foreground hover:text-foreground">
          <Icon className="size-4" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}
