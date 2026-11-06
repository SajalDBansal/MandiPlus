"use client";
import Link from "next/link";
import { useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useAppStore } from "@/stores/app-store";
import { fmtDate, fmtTime, isoDay } from "@/lib/format";
import { TODAY } from "@/lib/clock";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

const TONE = { danger: "bg-destructive-soft text-destructive", brand: "bg-accent text-accent-foreground", neutral: "bg-muted", success: "bg-success-soft text-success" } as const;

export function NotificationsView() {
  const { notifications, markNotification, markAllRead, settings, updateSettings } = useAppStore(useShallow((s) => ({ notifications: s.notifications, markNotification: s.markNotification, markAllRead: s.markAllRead, settings: s.settings, updateSettings: s.updateSettings })));
  const [f, setF] = useState("all");
  const unread = notifications.filter((n) => !n.read).length;
  const list = notifications.filter((n) => f === "all" || (f === "unread" ? !n.read : n.kind === f)).sort((a, b) => b.at.localeCompare(a.at));
  const prefs = [["due", "Payment due & overdue", "Morning summary at 9:00 AM"], ["limit", "Credit limit warnings", "While making a bill"], ["truck", "Truck updates", "Loading, delays, delivery"], ["report", "Automatic reports", "When a scheduled PDF is ready"], ["stock", "Low stock", "Below 7 days of sales"]] as const;
  return (
    <>
      <PageHeader eyebrow={unread ? `${unread} unread` : "All caught up"} title="Notifications" actions={<Button variant="outline" onClick={markAllRead} disabled={!unread}>Mark all as read</Button>} />
      <section data-section className="flex flex-wrap items-start gap-5">
        <div className="flex min-w-0 flex-[2_1_600px] flex-col gap-3 rounded-[26px] bg-card p-5 sm:p-6">
          <div role="tablist" aria-label="Filter" className="flex max-w-full overflow-x-auto no-scrollbar [&>*]:shrink-0 [&>*]:whitespace-nowrap gap-0.5 self-start rounded-full bg-muted p-[3px]">
            {[["all", "All"], ["unread", "Unread"], ["payment", "Payments"], ["transport", "Transport"], ["report", "Reports"], ["stock", "Stock"]].map(([k, l]) => (
              <button key={k} role="tab" aria-selected={f === k} onClick={() => setF(k)} className={cn("h-9 cursor-pointer rounded-full px-4 text-[13px]", f === k ? "bg-card font-semibold shadow-sm" : "text-foreground/70")}>{l}</button>
            ))}
          </div>
          <ul className="flex flex-col">
            {list.map((n, i) => (
              <li key={n.id} className="flex gap-3.5 border-b border-border px-1 py-4 last:border-0">
                <span aria-hidden className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl text-[11px] font-bold", TONE[n.tone])}>{n.tag}</span>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <span className={cn("text-sm", n.read ? "font-medium" : "font-bold")}>{n.title}</span>
                    {!n.read && <span className="size-2 shrink-0 rounded-full bg-primary" />}
                    <span className="ml-auto text-xs whitespace-nowrap text-muted-foreground">{isoDay(n.at) === TODAY ? fmtTime(n.at) : fmtDate(n.at)}</span>
                  </div>
                  <div className="text-[13px] text-foreground/80">{n.detail}</div>
                  <div className="mt-1.5 flex flex-wrap gap-2">
                    <Button size="sm" variant={i === 0 && !n.read ? "default" : "secondary"} asChild><Link href={n.href} onClick={() => markNotification(n.id)}>{n.action}</Link></Button>
                    <Button size="sm" variant="ghost" onClick={() => markNotification(n.id, !n.read)}>{n.read ? "Mark unread" : "Mark read"}</Button>
                  </div>
                </div>
              </li>
            ))}
            {!list.length && <li className="py-8 text-center text-sm text-muted-foreground">Nothing here.</li>}
          </ul>
        </div>
        <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-1 rounded-[26px] bg-card p-5 sm:p-6">
          <h2 className="mb-1 text-base font-semibold">Alert me about</h2>
          {prefs.map(([k, l, s]) => (
            <div key={k} className="flex items-center gap-4 border-t border-border py-3">
              <div className="min-w-0 flex-1"><div className="text-sm font-medium">{l}</div><div className="text-xs text-muted-foreground">{s}</div></div>
              <Switch aria-label={l} checked={settings.alerts[k]} onCheckedChange={(c) => updateSettings({ alerts: { ...settings.alerts, [k]: c } })} />
            </div>
          ))}
        </aside>
      </section>
    </>
  );
}
