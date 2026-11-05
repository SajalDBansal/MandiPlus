"use client";
import Link from "next/link";
import { useMemo } from "react";
import {
  FileText,
  Mic,
  PencilLine,
  Receipt,
  ReceiptText,
  Search,
  Settings2,
  Share2,
  ShoppingBasket,
  Truck,
  UserPlus,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { ActivityEntry } from "@/lib/types";
import { useAppStore } from "@/stores/app-store";
import { fmtDate, fmtTime, isoDay } from "@/lib/format";
import { TODAY } from "@/lib/clock";
import { cn } from "@/lib/utils";

const KIND_ICON: Record<ActivityEntry["kind"], LucideIcon> = {
  bill: ReceiptText,
  purchase: ShoppingBasket,
  update: PencilLine,
  query: Search,
  payment: Wallet,
  expense: Receipt,
  transport: Truck,
  share: Share2,
  party: UserPlus,
  report: FileText,
  system: Settings2,
};

const STATUS_DOT: Record<ActivityEntry["status"], string> = {
  done: "bg-success",
  waiting: "bg-primary",
  undone: "bg-destructive",
};

const STATUS_LABEL: Record<ActivityEntry["status"], string> = {
  done: "Done",
  waiting: "Waiting for confirm",
  undone: "Undone",
};

/**
 * Most recent entries from the activity log.
 * On the 3-column desktop dashboard it fills whatever height is left in the
 * right-hand column (`xl:[contain:size]` stops it from stretching the row) and
 * fades out at the bottom; elsewhere it takes its natural height (two columns
 * when the card is wide).
 */
export function LatestActivity({ className, limit = 8 }: { className?: string; limit?: number }) {
  const activity = useAppStore((s) => s.activity);
  const items = useMemo(() => [...activity].sort((a, b) => b.seq - a.seq).slice(0, limit), [activity, limit]);

  return (
    <section
      aria-label="Latest activity"
      className={cn("@container relative flex min-h-0 flex-col gap-3 overflow-hidden rounded-[22px] bg-card p-[18px] xl:min-h-56 xl:[contain:size]", className)}
    >
      <div className="flex items-center justify-between">
        <h2 className="text-[15px] font-semibold">Latest activity</h2>
        <Link href="/activity" className="text-xs font-medium text-brand-text hover:underline">
          View all →
        </Link>
      </div>

      {items.length ? (
        <ol className="flex min-h-0 flex-col gap-1 @2xl:grid @2xl:grid-cols-2 @2xl:gap-x-5">
          {items.map((a, i) => {
            const Icon = KIND_ICON[a.kind] ?? Settings2;
            const when = isoDay(a.at) === TODAY ? fmtTime(a.at) : fmtDate(a.at);
            const body = (
              <>
                <span className="relative flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground/80">
                  <Icon className="size-4" aria-hidden />
                  {a.source === "voice" && (
                    <span className="absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground ring-2 ring-card">
                      <Mic className="size-2.5" aria-label="By voice" />
                    </span>
                  )}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[13px] font-semibold">{a.title}</span>
                    <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
                      <span className={cn("size-1.5 rounded-full", STATUS_DOT[a.status])} title={STATUS_LABEL[a.status]} />
                      <span className="sr-only">{STATUS_LABEL[a.status]},</span>
                      {when}
                    </span>
                  </span>
                  <span className="truncate text-xs text-muted-foreground">{a.detail}</span>
                </span>
              </>
            );
            return (
              // Natural-height layouts (phones, tablets) show 6; the desktop column clips with a fade.
              <li key={a.id} className={cn(i >= 6 && "hidden xl:block")}>
                {a.href ? (
                  <Link href={a.href} className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-1.5 transition-colors hover:bg-muted">
                    {body}
                  </Link>
                ) : (
                  <div className="-mx-2 flex items-center gap-3 px-2 py-1.5">{body}</div>
                )}
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="py-6 text-center text-sm text-muted-foreground">Nothing yet today.</p>
      )}

      {/* Fade where the list is clipped by the column height (desktop only). */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 hidden h-12 rounded-b-[22px] bg-linear-to-t from-card to-transparent xl:block" />
    </section>
  );
}
