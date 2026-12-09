"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const fmtDay = (d: string) =>
  new Date(`${d}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

/** One series, so no legend: the card title names it. Hover shows the day's count. */
export function DailyLeadsChart({ data }: { data: { day: string; created: number }[] }) {
  return (
    <div className="mt-3 h-56" role="img" aria-label="New leads per day">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -12 }} barCategoryGap={2}>
          <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
          <XAxis
            dataKey="day"
            tickFormatter={fmtDay}
            tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
            axisLine={false}
            tickLine={false}
            minTickGap={16}
          />
          <YAxis
            allowDecimals={false}
            tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v: number) => new Intl.NumberFormat("en-IN", { notation: "compact" }).format(v)}
          />
          <Tooltip
            cursor={{ fill: "hsl(var(--muted))" }}
            labelFormatter={(d) => fmtDay(String(d))}
            formatter={(v) => [new Intl.NumberFormat("en-IN").format(Number(v)), "New leads"]}
            contentStyle={{ borderRadius: 8, border: "1px solid hsl(var(--border))", fontSize: 12 }}
          />
          <Bar isAnimationActive={false} dataKey="created" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} maxBarSize={28} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
