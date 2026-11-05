"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useShallow } from "zustand/react/shallow";
import { ChevronDown, LogOut, MonitorSmartphone, Moon, Settings, Store, UserRound } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { useAppStore } from "@/stores/app-store";
import { useAuthStore } from "@/stores/auth-store";

export function AccountMenu() {
  const [confirm, setConfirm] = useState(false);
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const logout = useAuthStore((s) => s.logout);
  const { user, firm, bills } = useAppStore(useShallow((s) => ({ user: s.users.find((u) => u.id === s.currentUserId), firm: s.firm, bills: s.bills })));
  const drafts = useMemo(() => bills.filter((b) => b.status === "draft").map((b) => b.no), [bills]);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className="flex shrink-0 cursor-pointer items-center gap-2.5 rounded-full text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 lg:h-12 lg:bg-card lg:py-1 lg:pr-1 lg:pl-1 xl:pr-3" aria-label="Account menu">
            <span className="flex size-10 items-center justify-center rounded-full bg-accent text-sm font-semibold text-accent-foreground">{user?.initials}</span>
            <span className="hidden flex-col xl:flex">
              <span className="text-[13px] leading-tight font-semibold whitespace-nowrap">{user?.name}</span>
              <span className="text-xs text-muted-foreground">{user?.role === "owner" ? "Owner" : "Staff"}</span>
            </span>
            <ChevronDown className="hidden size-4 text-muted-foreground xl:block" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
          <DropdownMenuLabel className="flex items-center gap-3">
            <span className="flex size-11 items-center justify-center rounded-full bg-accent font-bold text-accent-foreground">{user?.initials}</span>
            <span>
              <span className="block font-semibold">{user?.name}</span>
              <span className="block text-xs text-muted-foreground">{user?.roleLabel.split(" · ")[0]} · {firm.name}</span>
            </span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link href="/settings#profile"><UserRound />My profile</Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href="/settings#firm"><Store />Switch firm<span className="ml-auto text-xs text-muted-foreground">1 firm</span></Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href="/settings"><Settings />Settings</Link>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={(e) => { e.preventDefault(); setTheme(resolvedTheme === "dark" ? "light" : "dark"); }}>
            <Moon />Theme<span className="ml-auto text-xs text-muted-foreground capitalize">{resolvedTheme}</span>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href="/settings#users"><MonitorSmartphone />Devices &amp; users</Link>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setConfirm(true)}>
            <LogOut />Log out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Log out of MandiKhata?</AlertDialogTitle>
            <AlertDialogDescription>
              Your data stays saved.
              {drafts.length > 0 && <> Draft {drafts.length === 1 ? "bill" : "bills"} <b className="text-foreground">{drafts.join(", ")}</b> will wait for you.</>}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Label className="text-sm font-normal">
            <Checkbox /> Also log out of all other devices
          </Label>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                logout();
                router.push("/login");
              }}
            >
              Log out
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
