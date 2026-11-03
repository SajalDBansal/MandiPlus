import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * MandiKhata mark: a mandi tarazu (weighing scale) with grain heaps in both pans,
 * balanced on a microphone. Weighing = the mandi, balance = the khata, mic = the voice agent.
 * The ink uses currentColor; the mic and grain use the brand accent.
 */
export function LogoMark({ className, small }: { className?: string; small?: boolean }) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden className={cn("size-10 shrink-0", className)}>
      {small ? (
        <>
          <rect x="18" y="1" width="12" height="16" rx="6" fill="var(--primary)" />
          <path d="M24 20v21M13 44h22M4 24h40" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
          <path d="M1 31h18a9 8 0 0 1-18 0zM29 31h18a9 8 0 0 1-18 0z" fill="currentColor" />
        </>
      ) : (
        <>
          <rect x="19.5" y="2" width="9" height="14.5" rx="4.5" fill="var(--primary)" />
          <path d="M16 10.5a8 8 0 0 0 16 0" fill="none" stroke="var(--primary)" strokeWidth="3" strokeLinecap="round" />
          <path d="M24 18.5v24M15 44.5h18M5 24h38" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" />
          <path d="M9 24v8M39 24v8" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M3 35.5Q9 24.5 15 35.5zM33 35.5Q39 24.5 45 35.5z" fill="var(--primary)" />
          <path d="M1.5 35h15a7.5 6 0 0 1-15 0zM31.5 35h15a7.5 6 0 0 1-15 0z" fill="currentColor" />
        </>
      )}
    </svg>
  );
}

export function Logo({ href = "/", className, label = true }: { href?: string; className?: string; label?: boolean }) {
  return (
    <Link href={href} className={cn("flex items-center gap-2.5 text-foreground", className)} aria-label="MandiKhata home">
      <LogoMark className="size-9" />
      {label && (
        <span className="text-lg font-bold tracking-tight">
          Mandi<span className="text-brand-text">Khata</span>
        </span>
      )}
    </Link>
  );
}
