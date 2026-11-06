"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAgentStore } from "@/stores/agent-store";
import { useAppStore } from "@/stores/app-store";
import { setMuted } from "@/lib/munim";

/** Side effects of the agent: navigation it asks for, and muting its voice per Settings. */
export function AgentEffects() {
  const router = useRouter();
  const navigateTo = useAgentStore((s) => s.navigateTo);
  const readTotals = useAppStore((s) => s.settings.readTotals);

  useEffect(() => {
    if (!navigateTo) return;
    router.push(navigateTo);
    useAgentStore.getState().clearNavigate();
  }, [navigateTo, router]);

  useEffect(() => setMuted(!readTotals), [readTotals]);

  return null;
}
