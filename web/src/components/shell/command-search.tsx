"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useShallow } from "zustand/react/shallow";
import { FileText, Search, Truck, User } from "lucide-react";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { useAppStore } from "@/stores/app-store";
import { NAV } from "@/lib/nav";
import { billTotal } from "@/lib/calc";
import { inr } from "@/lib/format";

export function CommandSearch() {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const { parties, bills, trips } = useAppStore(useShallow((s) => ({ parties: s.parties, bills: s.bills, trips: s.trips })));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLTextAreaElement))) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const go = (href: string) => {
    setOpen(false);
    router.push(href);
  };
  const partyName = (id: string) => parties.find((p) => p.id === id)?.name ?? "";

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Search"
        className="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full bg-secondary text-foreground transition-colors hover:bg-secondary/80 sm:hidden"
      >
        <Search className="size-[18px]" />
      </button>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="hidden h-11 min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-full bg-card px-4 text-left text-sm text-muted-foreground ring-1 ring-border/60 transition-colors hover:text-foreground sm:flex lg:h-12 lg:ring-0"
      >
        <Search className="size-[18px] shrink-0" />
        <span className="truncate">Search parties, bills, trucks, pages…</span>
        <kbd className="ml-auto hidden shrink-0 rounded-lg border border-border px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap lg:inline">Ctrl K</kbd>
      </button>
      <CommandDialog open={open} onOpenChange={setOpen}>
        <CommandInput placeholder="Type a party, bill no., truck or page…" />
        <CommandList>
          <CommandEmpty>Nothing found.</CommandEmpty>
          <CommandGroup heading="Parties">
            {parties.map((p) => (
              <CommandItem key={p.id} value={`${p.name} ${p.alias} ${p.city} ${p.code} ${p.phone}`} onSelect={() => go(`/parties/${p.id}`)}>
                <User />
                <span className="font-medium">{p.name}</span>
                <span className="ml-auto text-xs text-muted-foreground">{p.city}</span>
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading="Bills">
            {bills
              .filter((b) => b.status !== "cancelled")
              .slice()
              .reverse()
              .map((b) => (
                <CommandItem key={b.id} value={`${b.no} ${partyName(b.partyId)}`} onSelect={() => go(`/bills/${b.no}`)}>
                  <FileText />
                  <span className="font-medium">{b.no}</span>
                  <span className="truncate text-muted-foreground">{partyName(b.partyId)}</span>
                  <span className="ml-auto text-xs tabular-nums">{inr(billTotal(b))}</span>
                </CommandItem>
              ))}
          </CommandGroup>
          <CommandGroup heading="Trucks">
            {trips.map((t) => (
              <CommandItem key={t.id} value={`${t.vehicleNo} ${t.to} ${t.driver}`} onSelect={() => go("/transport")}>
                <Truck />
                <span className="font-medium">{t.vehicleNo}</span>
                <span className="text-muted-foreground">→ {t.to}</span>
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading="Pages">
            {NAV.map((n) => {
              const Icon = n.icon;
              return (
                <CommandItem key={n.href} value={`page ${n.label}`} onSelect={() => go(n.href)}>
                  <Icon />
                  {n.label}
                </CommandItem>
              );
            })}
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </>
  );
}
