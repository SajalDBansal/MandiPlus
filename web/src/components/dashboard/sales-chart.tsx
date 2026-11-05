"use client";
import { useMemo, useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Line, Pie, PieChart, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { useAppStore } from "@/stores/app-store";
import { useDayStats } from "@/hooks/use-today";
import { withToday } from "@/lib/calc";
import { fmtWeekday, inr, lakh } from "@/lib/format";
import { TODAY } from "@/lib/clock";
import { cn } from "@/lib/utils";

const config = {
  sales: { label: "Sales", color: "var(--chart-1)" },
  purchase: { label: "Purchase", color: "var(--chart-2)" },
  cash: { label: "Cash", color: "var(--chart-2)" },
  upi: { label: "UPI", color: "var(--chart-1)" },
  udhaar: { label: "Udhaar", color: "var(--chart-3)" },
} satisfies ChartConfig;

type ChartType = "bar" | "line" | "stack" | "mix";
type Range = "7D" | "30D" | "12M";

const TYPES: { id: ChartType; label: string; title: string; sub: string }[] = [
  { id: "bar", label: "Bar", title: "Sales vs purchase", sub: "Daily totals" },
  { id: "line", label: "Line", title: "Sales vs purchase trend", sub: "Shaded area = gross margin" },
  { id: "stack", label: "By account", title: "Sales by account", sub: "Cash · UPI · Udhaar" },
  { id: "mix", label: "Mix", title: "Payment mix", sub: "Share of sales by account" },
];

const yFmt = (v: number) => (v >= 1e5 ? lakh(v, v >= 1e6 ? 0 : 1) : v >= 1000 ? `${Math.round(v / 1000)}k` : String(v));

export function SalesChart({ className }: { className?: string }) {
  const [type, setType] = useState<ChartType>("bar");
  const [range, setRange] = useState<Range>("7D");
  const series = useAppStore((s) => s.series);
  const d = useDayStats();

  const data = useMemo(() => {
    const today = { label: range === "12M" ? "Nov" : range === "7D" ? fmtWeekday(TODAY).replace(",", "").split(" ").slice(0, 2).join(" ") : "21 Nov", sales: d.salesTotal, purchase: d.purchaseTotal, cash: d.cash, upi: d.upi, udhaar: d.udhaar };
    if (range === "7D") return withToday(series.d7, today, "append");
    if (range === "30D") return withToday(series.d30, today, "append");
    return withToday(series.m12, today, "addLast");
  }, [series, range, d]);

  const totals = useMemo(() => {
    const t = data.reduce((a, p) => ({ sales: a.sales + p.sales, purchase: a.purchase + p.purchase, cash: a.cash + p.cash, upi: a.upi + p.upi, udhaar: a.udhaar + p.udhaar }), { sales: 0, purchase: 0, cash: 0, upi: 0, udhaar: 0 });
    return t;
  }, [data]);

  const meta = TYPES.find((t) => t.id === type)!;
  const mix = [
    { key: "cash", name: "Cash", value: type === "mix" && range === "7D" ? d.cash : totals.cash, fill: "var(--color-cash)" },
    { key: "upi", name: "UPI", value: type === "mix" && range === "7D" ? d.upi : totals.upi, fill: "var(--color-upi)" },
    { key: "udhaar", name: "Udhaar", value: type === "mix" && range === "7D" ? d.udhaar : totals.udhaar, fill: "var(--color-udhaar)" },
  ];
  const mixTotal = mix.reduce((a, m) => a + m.value, 0) || 1;
  const tooltip = <ChartTooltipContent valueFormatter={(v) => inr(v)} />;
  const rangeLabel = range === "7D" ? "last 7 days" : range === "30D" ? "last 30 days" : "last 12 months";

  return (
    <section data-section id="sales" aria-label="Sales graph" className={cn("flex min-w-0 flex-col gap-4 rounded-[26px] bg-card p-5 sm:p-6", className)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{meta.title}</h2>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {meta.sub} · {type === "mix" && range === "7D" ? "today" : rangeLabel} · total sales {inr(type === "mix" && range === "7D" ? d.salesTotal : totals.sales)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Seg value={type} onChange={(v) => setType(v as ChartType)} options={TYPES.map((t) => ({ value: t.id, label: t.label }))} label="Chart type" />
          <Seg value={range} onChange={(v) => setRange(v as Range)} options={["7D", "30D", "12M"].map((r) => ({ value: r, label: r }))} label="Range" />
        </div>
      </div>

      <div className="flex flex-wrap gap-4 text-xs">
        {(type === "stack" || type === "mix" ? ["cash", "upi", "udhaar"] : ["sales", "purchase"]).map((k) => (
          <span key={k} className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-[3px]" style={{ background: config[k as keyof typeof config].color }} />
            {config[k as keyof typeof config].label}
          </span>
        ))}
      </div>

      {type === "bar" && (
        <ChartContainer config={config} className="aspect-auto h-[240px] w-full">
          <BarChart data={data} margin={{ left: -8, right: 4 }} barGap={4}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={12} />
            <YAxis tickLine={false} axisLine={false} tickFormatter={yFmt} width={44} />
            <ChartTooltip cursor={{ radius: 8 }} content={tooltip} />
            <Bar dataKey="sales" fill="var(--color-sales)" radius={[6, 6, 2, 2]} maxBarSize={22} />
            <Bar dataKey="purchase" fill="var(--color-purchase)" radius={[6, 6, 2, 2]} maxBarSize={22} />
          </BarChart>
        </ChartContainer>
      )}
      {type === "line" && (
        <ChartContainer config={config} className="aspect-auto h-[240px] w-full">
          <AreaChart data={data} margin={{ left: -8, right: 8 }}>
            <defs>
              <linearGradient id="fillSales" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="var(--color-sales)" stopOpacity={0.28} />
                <stop offset="95%" stopColor="var(--color-sales)" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={12} />
            <YAxis tickLine={false} axisLine={false} tickFormatter={yFmt} width={44} />
            <ChartTooltip content={tooltip} />
            <Area dataKey="sales" type="monotone" stroke="var(--color-sales)" strokeWidth={3} fill="url(#fillSales)" />
            <Line dataKey="purchase" type="monotone" stroke="var(--color-purchase)" strokeWidth={2.5} strokeDasharray="6 5" dot={false} />
          </AreaChart>
        </ChartContainer>
      )}
      {type === "stack" && (
        <ChartContainer config={config} className="aspect-auto h-[240px] w-full">
          <BarChart data={data} margin={{ left: -8, right: 4 }}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={12} />
            <YAxis tickLine={false} axisLine={false} tickFormatter={yFmt} width={44} />
            <ChartTooltip content={tooltip} />
            <Bar dataKey="cash" stackId="a" fill="var(--color-cash)" maxBarSize={34} />
            <Bar dataKey="upi" stackId="a" fill="var(--color-upi)" maxBarSize={34} />
            <Bar dataKey="udhaar" stackId="a" fill="var(--color-udhaar)" radius={[6, 6, 0, 0]} maxBarSize={34} />
          </BarChart>
        </ChartContainer>
      )}
      {type === "mix" && (
        <div className="flex flex-wrap items-center gap-8">
          <div className="relative size-[220px] shrink-0">
            <ChartContainer config={config} className="aspect-square size-[220px]">
              <PieChart>
                <ChartTooltip content={<ChartTooltipContent hideLabel valueFormatter={(v) => inr(v)} />} />
                <Pie data={mix} dataKey="value" nameKey="name" innerRadius={66} outerRadius={100} paddingAngle={2} strokeWidth={0}>
                  {mix.map((m) => (
                    <Cell key={m.key} fill={m.fill} />
                  ))}
                </Pie>
              </PieChart>
            </ChartContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-xs text-muted-foreground">{range === "7D" ? "Today" : rangeLabel}</span>
              <span className="text-xl font-bold">{lakh(mixTotal, 2)}</span>
            </div>
          </div>
          <ul className="flex min-w-56 flex-1 flex-col gap-3">
            {mix.map((m) => (
              <li key={m.key} className="flex items-center gap-2.5 border-b border-border pb-2.5 text-sm">
                <span className="size-3 rounded-[4px]" style={{ background: config[m.key as keyof typeof config].color }} />
                <span className="flex-1">{m.name}</span>
                <span className="font-semibold tabular-nums">{inr(m.value)}</span>
                <span className="w-10 text-right text-xs text-muted-foreground">{Math.round((m.value / mixTotal) * 100)}%</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function Seg({ value, onChange, options, label }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex max-w-full overflow-x-auto no-scrollbar [&>*]:shrink-0 [&>*]:whitespace-nowrap gap-0.5 rounded-full bg-muted p-[3px]">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn("h-8 cursor-pointer rounded-full px-3 text-xs transition-colors", value === o.value ? "bg-card font-semibold shadow-sm" : "text-foreground/70 hover:text-foreground")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
