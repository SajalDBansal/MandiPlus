import {
  LayoutGrid,
  FilePlus2,
  ReceiptText,
  ArrowDownLeft,
  ArrowUpRight,
  Users,
  BarChart3,
  BookOpen,
  Truck,
  Package,
  History,
  Settings,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  match?: string[];
}

export const NAV: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutGrid },
  { href: "/bills/new", label: "New bill", icon: FilePlus2 },
  { href: "/bills", label: "Bills register", icon: ReceiptText, match: ["/bills/MB", "/bills/PB", "/documents", "/share"] },
  { href: "/debtors", label: "Debtors", icon: ArrowDownLeft },
  { href: "/creditors", label: "Creditors", icon: ArrowUpRight },
  { href: "/parties", label: "Parties", icon: Users },
  { href: "/reports", label: "Reports", icon: BarChart3 },
  { href: "/ledgers", label: "Account ledgers", icon: BookOpen },
  { href: "/transport", label: "Transportation", icon: Truck },
  { href: "/stock", label: "Stock", icon: Package },
  { href: "/activity", label: "Activity log", icon: History },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function isActive(item: NavItem, pathname: string) {
  if (item.href === "/bills") return pathname === "/bills" || (item.match ?? []).some((m) => pathname.startsWith(m));
  if (item.href === "/bills/new") return pathname === "/bills/new";
  return pathname === item.href || pathname.startsWith(`${item.href}/`) || (item.match ?? []).some((m) => pathname.startsWith(m));
}
