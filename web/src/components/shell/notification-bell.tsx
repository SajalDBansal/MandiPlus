"use client";
import Link from "next/link";
import { Bell } from "lucide-react";
import { useAppStore } from "@/stores/app-store";

export function NotificationBell() {
  const unread = useAppStore((s) => s.notifications.filter((n) => !n.read).length);
  return (
    <Link href="/notifications" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`} className="relative flex size-10 items-center justify-center rounded-full bg-secondary hover:bg-secondary/80">
      <Bell className="size-[18px]" />
      {unread > 0 && <span className="absolute top-2 right-2.5 size-2 rounded-full bg-primary ring-2 ring-secondary" />}
    </Link>
  );
}
