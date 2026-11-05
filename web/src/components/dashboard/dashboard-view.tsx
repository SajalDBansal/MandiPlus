"use client";
import Link from "next/link";
import { motion } from "motion/react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { VoiceAgentCard } from "@/components/voice/voice-agent-card";
import { AiWorkPanel } from "@/components/voice/ai-work-panel";
import { KpiColumn } from "./kpi-column";
import { LatestActivity } from "./latest-activity";
import { SalesChart } from "./sales-chart";
import { BusinessStats } from "./business-stats";
import { PartiesRow } from "./parties-row";
import { TodaysBills } from "./todays-bills";
import { TransportCard } from "./transport-card";
import { useAppStore } from "@/stores/app-store";
import { LiveDate } from "./live-date";

const fade = { initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 } };

export function DashboardView() {
  const user = useAppStore((s) => s.users.find((u) => u.id === s.currentUserId));
  const wake = useAppStore((s) => s.settings.wakeWord);
  return (
    <>
      <div data-section id="top" className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3 pt-1 lg:px-1 lg:pt-0">
        <div className="min-w-0">
          <LiveDate variant="inline" className="block text-[13px] font-medium text-muted-foreground sm:hidden" />
          <h1 className="text-[26px] leading-tight font-semibold tracking-tight sm:text-3xl xl:text-[32px]">Namaste, {user?.name.split(" ")[0]}</h1>
          <p className="mt-1 max-w-[72ch] text-sm text-pretty text-muted-foreground">Say “{wake}” to work by voice — or use the forms, everything works both ways.</p>
        </div>
        <div className="hidden flex-wrap gap-2.5 sm:flex">
          <LiveDate />
          <Button variant="ink" asChild>
            <Link href="/bills/new"><Plus />New bill</Link>
          </Button>
        </div>
      </div>

      {/*
        Hero layout (named grid areas):
          < lg  one column: voice, AI panel, KPIs, activity
          lg    voice | ai          ≥ xl  voice | ai | acct
                kpi   | ai                voice | ai | act
                act     act               tiles | ai | act
        On xl the middle row is flexible: the spare height (the AI panel is the
        tallest block) goes to the voice chat area and the activity feed.
      */}
      <motion.section
        {...fade}
        transition={{ duration: 0.35 }}
        data-section
        id="voice"
        className="grid grid-cols-1 items-stretch gap-4 sm:gap-5 lg:grid-cols-2 lg:[grid-template-areas:'voice_ai'_'kpi_ai'_'act_act'] xl:grid-cols-[minmax(0,0.95fr)_minmax(0,1.4fr)_minmax(0,0.95fr)] xl:grid-rows-[auto_minmax(0,1fr)_auto] xl:[grid-template-areas:'voice_ai_acct'_'voice_ai_act'_'tiles_ai_act']"
      >
        <VoiceAgentCard className="lg:[grid-area:voice]" />
        <AiWorkPanel className="lg:[grid-area:ai]" />
        <KpiColumn className="lg:[grid-area:kpi]" />
        <LatestActivity className="lg:[grid-area:act]" />
      </motion.section>

      <motion.div {...fade} transition={{ duration: 0.35, delay: 0.05 }} className="grid grid-cols-1 gap-4 sm:gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <SalesChart />
        <BusinessStats />
      </motion.div>

      <motion.div {...fade} transition={{ duration: 0.35, delay: 0.1 }}>
        <PartiesRow />
      </motion.div>

      <motion.div {...fade} transition={{ duration: 0.35, delay: 0.15 }} className="grid grid-cols-1 gap-4 sm:gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <TodaysBills />
        <TransportCard />
      </motion.div>
    </>
  );
}
