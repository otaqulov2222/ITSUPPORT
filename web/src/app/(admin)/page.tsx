"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import type { BranchStat, CountItem, DailyPoint, HourPoint, StatsOverview } from "@/lib/types";
import {
  categoryLabelUz,
  formatDayLabel,
  formatDuration,
  formatTime,
  priorityLabelUz,
  statusLabelUz,
} from "@/lib/format";
import { ErrorBox, Spinner } from "@/components/ui";

const pad = (n: number) => String(n).padStart(2, "0");

const STATUS_HEX: Record<string, string> = {
  NEW: "#38BDF8",
  REOPENED: "#0284C7",
  HUMAN_SUPPORT: "#F43F5E",
  WAITING_FOR_EMPLOYEE: "#FB923C",
  IN_PROGRESS: "#F59E0B",
  AI_DIAGNOSING: "#A78BFA",
  AI_RESOLVING: "#8B5CF6",
  RESOLVED: "#10B981",
  CLOSED: "#059669",
};

const PRIORITY_HEX: Record<string, string> = {
  CRITICAL: "#F43F5E",
  HIGH: "#F59E0B",
  MEDIUM: "#7A35AD",
  LOW: "#94A3B8",
};

const TONE_STYLES = {
  purple: {
    bar: "from-[#662D91] to-[#A866FA]",
    icon: "bg-[#662D91]/10 text-[#662D91] ring-[#662D91]/20",
  },
  blue: {
    bar: "from-sky-500 to-blue-400",
    icon: "bg-sky-500/10 text-sky-700 ring-sky-500/20",
  },
  green: {
    bar: "from-emerald-500 to-teal-400",
    icon: "bg-emerald-500/10 text-emerald-700 ring-emerald-500/20",
  },
  amber: {
    bar: "from-amber-400 to-[#FFCC00]",
    icon: "bg-amber-500/10 text-amber-700 ring-amber-500/20",
  },
  red: {
    bar: "from-rose-500 to-pink-500",
    icon: "bg-rose-500/10 text-rose-700 ring-rose-500/20",
  },
} as const;

const ICON = {
  users: "M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0",
  chat: "M21 12a8 8 0 01-11.6 7.1L3 21l1.9-5.4A8 8 0 1121 12z",
  spark: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z",
  ticket: "M4 7a2 2 0 012-2h12a2 2 0 012 2v3a2 2 0 000 4v3a2 2 0 01-2 2H6a2 2 0 01-2-2v-3a2 2 0 000-4V7z",
  alert: "M12 9v4m0 4h.01M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z",
  check: "M5 13l4 4L19 7",
};

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

function KpiCard({
  label,
  value,
  hint,
  href,
  tone,
  icon,
}: {
  label: string;
  value: string | number;
  hint: string;
  href: string;
  tone: keyof typeof TONE_STYLES;
  icon: string;
}) {
  const s = TONE_STYLES[tone];
  return (
    <Link
      href={href}
      className="group relative overflow-hidden rounded-2xl border border-purple-100/90 bg-white p-4 shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:border-purple-200 hover:shadow-lg hover:shadow-purple-900/[0.06]"
    >
      <div className={`absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r ${s.bar} opacity-85 transition-opacity group-hover:opacity-100`} />
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            {label}
          </div>
          <div className="mt-1.5 text-[26px] font-bold leading-none tabular-nums tracking-tight text-slate-900">
            {value}
          </div>
        </div>
        <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ring-1 ${s.icon}`}>
          <Icon d={icon} />
        </div>
      </div>
      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
        <span className="truncate">{hint}</span>
        <span className="shrink-0 font-semibold text-[#662D91] opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100">
          →
        </span>
      </div>
    </Link>
  );
}

function Panel({
  title,
  subtitle,
  badge,
  className = "",
  children,
}: {
  title: string;
  subtitle?: string;
  badge?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`rounded-2xl border border-purple-100/90 bg-white p-5 shadow-card ${className}`}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-bold tracking-tight text-slate-900">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
        </div>
        {badge}
      </div>
      {children}
    </section>
  );
}

/** Professional SVG Donut Chart */
function DonutChart({
  items,
  total,
  colorOf,
  labelOf,
  centerLabel,
}: {
  items: CountItem[];
  total: number;
  colorOf: (key: string) => string;
  labelOf: (key: string) => string;
  centerLabel: string;
}) {
  if (items.length === 0 || total === 0) {
    return (
      <div className="flex h-48 flex-col items-center justify-center text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-purple-50 text-purple-300">
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.6">
            <circle cx="12" cy="12" r="9" />
          </svg>
        </div>
        <p className="mt-2 text-xs text-slate-400">Hozircha ma&apos;lumot yo&apos;q</p>
      </div>
    );
  }

  const r = 52;
  const cx = 70;
  const cy = 70;
  const circumference = 2 * Math.PI * r;
  let offset = 0;

  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row">
      <div className="relative shrink-0">
        <svg viewBox="0 0 140 140" className="h-36 w-36 -rotate-90">
          <circle cx={cx} cy={cy} r={r} fill="none" stroke="#F1F5F9" strokeWidth="16" />
          {items.map((item) => {
            const frac = item.count / total;
            const dash = frac * circumference;
            const gap = items.length > 1 ? 3 : 0;
            const el = (
              <circle
                key={item.key}
                cx={cx}
                cy={cy}
                r={r}
                fill="none"
                stroke={colorOf(item.key)}
                strokeWidth="16"
                strokeDasharray={`${Math.max(0, dash - gap)} ${circumference}`}
                strokeDashoffset={-offset}
                strokeLinecap="butt"
              />
            );
            offset += dash;
            return el;
          })}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-bold tabular-nums text-slate-900">{total}</span>
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            {centerLabel}
          </span>
        </div>
      </div>

      <ul className="w-full min-w-0 flex-1 space-y-2.5">
        {items.map((item) => {
          const pct = Math.round((item.count / total) * 100);
          return (
            <li key={item.key} className="flex items-center justify-between gap-2 text-xs">
              <span className="flex min-w-0 items-center gap-2 text-slate-700">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: colorOf(item.key) }}
                />
                <span className="truncate font-medium">{labelOf(item.key)}</span>
              </span>
              <span className="shrink-0 font-mono text-slate-500">
                <strong className="font-semibold text-slate-800">{item.count}</strong> · {pct}%
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** 7-day grouped bar chart with gridlines and value labels */
function DailyChart({ data }: { data: DailyPoint[] }) {
  const maxVal = Math.max(4, ...data.flatMap((d) => [d.conversations, d.tickets]));
  const step = Math.ceil(maxVal / 4);
  const top = step * 4;
  const ticks = [0, step, step * 2, step * 3, top];

  return (
    <div>
      <div className="relative h-56 pl-8 pt-4">
        {/* Horizontal gridlines + Y labels */}
        <div className="pointer-events-none absolute inset-0 bottom-9 left-8 top-4 flex flex-col justify-between">
          {[...ticks].reverse().map((v) => (
            <div key={v} className="relative flex items-center">
              <span className="absolute -left-8 w-6 text-right font-mono text-[10px] text-slate-400">
                {v}
              </span>
              <div className="w-full border-t border-dashed border-slate-200/80" />
            </div>
          ))}
        </div>

        {/* Bars */}
        <div className="relative flex h-full items-end gap-2 pb-9">
          {data.map((d, i) => {
            const isToday = i === data.length - 1;
            const convH = (d.conversations / top) * 100;
            const tickH = (d.tickets / top) * 100;
            return (
              <div key={d.date} className="group flex h-full flex-1 flex-col items-center justify-end">
                <div className="flex h-full w-full items-end justify-center gap-1.5">
                  <div className="relative flex h-full w-full max-w-[24px] flex-col justify-end">
                    {d.conversations > 0 && (
                      <span className="mb-1 text-center font-mono text-[10px] font-bold text-[#662D91]">
                        {d.conversations}
                      </span>
                    )}
                    <div
                      title={`${d.date} · Suhbatlar: ${d.conversations}`}
                      className={`w-full rounded-t-lg transition-all duration-300 ${
                        isToday
                          ? "bg-gradient-to-t from-[#522178] to-[#8B3FD9] shadow-sm shadow-purple-700/25"
                          : "bg-gradient-to-t from-[#7A35AD]/75 to-[#A866FA]/85 group-hover:from-[#662D91] group-hover:to-[#8B3FD9]"
                      }`}
                      style={{ height: d.conversations ? `${Math.max(6, convH)}%` : "3px", opacity: d.conversations ? 1 : 0.2 }}
                    />
                  </div>

                  <div className="relative flex h-full w-full max-w-[24px] flex-col justify-end">
                    {d.tickets > 0 && (
                      <span className="mb-1 text-center font-mono text-[10px] font-bold text-amber-600">
                        {d.tickets}
                      </span>
                    )}
                    <div
                      title={`${d.date} · Murojaatlar: ${d.tickets}`}
                      className={`w-full rounded-t-lg transition-all duration-300 ${
                        isToday
                          ? "bg-gradient-to-t from-amber-500 to-[#FFCC00] shadow-sm shadow-amber-500/25"
                          : "bg-gradient-to-t from-amber-400/75 to-[#FFD633]/85 group-hover:from-amber-500 group-hover:to-[#FFCC00]"
                      }`}
                      style={{ height: d.tickets ? `${Math.max(6, tickH)}%` : "3px", opacity: d.tickets ? 1 : 0.2 }}
                    />
                  </div>
                </div>

                <div className="absolute -bottom-0.5 flex flex-col items-center">
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${
                      isToday ? "bg-[#662D91]/10 text-[#662D91]" : "text-slate-500"
                    }`}
                  >
                    {isToday ? "Bugun" : formatDayLabel(d.date)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** 24-hour activity chart */
function HourlyChart({ data }: { data: HourPoint[] }) {
  const max = Math.max(1, ...data.map((d) => d.count));
  const peak = data.reduce((a, b) => (b.count > a.count ? b : a), data[0]);

  return (
    <div>
      <div className="relative flex h-40 items-end gap-1 rounded-xl bg-gradient-to-b from-[#FAF7FF]/70 to-white px-3 pb-2 pt-6 ring-1 ring-purple-100/70">
        {data.map((h) => {
          const isPeak = h.hour === peak.hour && h.count > 0;
          const pct = (h.count / max) * 100;
          return (
            <div key={h.hour} className="group relative flex h-full flex-1 flex-col items-center justify-end">
              {isPeak && (
                <span className="mb-1 rounded bg-amber-100 px-1 py-0.5 font-mono text-[9px] font-bold text-amber-800">
                  {h.count}
                </span>
              )}
              <div
                title={`${pad(h.hour)}:00 — ${h.count} ta suhbat`}
                className={`w-full rounded-t-md transition-all ${
                  isPeak
                    ? "bg-gradient-to-t from-amber-500 to-[#FFCC00] shadow-sm shadow-amber-500/30"
                    : h.count > 0
                      ? "bg-gradient-to-t from-[#662D91]/80 to-[#A866FA] hover:from-[#522178] hover:to-[#8B3FD9]"
                      : "bg-slate-200/70"
                }`}
                style={{ height: h.count ? `${Math.max(10, pct)}%` : "3px" }}
              />
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex justify-between px-3 font-mono text-[10px] text-slate-400">
        <span>00:00</span>
        <span>06:00</span>
        <span>12:00</span>
        <span>18:00</span>
        <span>23:00</span>
      </div>
    </div>
  );
}

function CategoryBars({ items, total }: { items: CountItem[]; total: number }) {
  if (items.length === 0) {
    return <p className="py-8 text-center text-xs text-slate-400">Hozircha ma&apos;lumot yo&apos;q</p>;
  }
  const max = Math.max(1, ...items.map((i) => i.count));
  return (
    <ul className="space-y-3.5">
      {items.map((item) => {
        const pct = total ? Math.round((item.count / total) * 100) : 0;
        return (
          <li key={item.key}>
            <div className="mb-1.5 flex items-center justify-between gap-3 text-xs">
              <span className="truncate font-semibold text-slate-700">{categoryLabelUz(item.key)}</span>
              <span className="shrink-0 font-mono text-slate-500">
                <strong className="font-semibold text-slate-900">{item.count}</strong> · {pct}%
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-purple-50">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#662D91] to-[#A866FA] transition-all duration-300"
                style={{ width: `${(item.count / max) * 100}%` }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function BranchList({ items }: { items: BranchStat[] }) {
  if (items.length === 0) {
    return <p className="py-8 text-center text-xs text-slate-400">Hozircha ma&apos;lumot yo&apos;q</p>;
  }
  const max = Math.max(1, ...items.map((b) => b.conversations));
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {items.map((b, idx) => (
        <li
          key={b.branch_id}
          className="flex items-center gap-3 rounded-xl border border-purple-100/70 bg-[#FCFBFF] px-3.5 py-2.5 transition hover:border-purple-200 hover:bg-purple-50/40"
        >
          <span
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-bold ${
              idx === 0
                ? "bg-[#FFCC00]/25 text-amber-900 ring-1 ring-[#FFCC00]/50"
                : "bg-[#662D91]/10 text-[#662D91]"
            }`}
          >
            {idx + 1}
          </span>
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex items-center justify-between gap-2 text-xs">
              <span className="truncate font-semibold text-slate-800">
                <span className="mr-1 font-mono text-slate-400">
                  {(b.code || "").replace(/^F-/i, "")}
                </span>
                {b.name}
              </span>
              <span className="shrink-0 rounded-md bg-white px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#662D91] shadow-sm ring-1 ring-purple-100">
                {b.conversations}
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-purple-100/70">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#662D91] to-[#A866FA]"
                style={{ width: `${(b.conversations / max) * 100}%` }}
              />
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function DashboardPage() {
  const [stats, setStats] = useState<StatsOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  useEffect(() => {
    const load = () =>
      api
        .stats()
        .then((s) => {
          setStats(s);
          setError(null);
          setUpdatedAt(new Date());
        })
        .catch((e: Error) => setError(e.message));
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, []);

  if (error && !stats) return <ErrorBox message={error} />;
  if (!stats) return <Spinner />;

  const aiShare = stats.conversations_total
    ? Math.round((stats.ai_enabled / stats.conversations_total) * 100)
    : 0;

  const peakHour = stats.hourly.reduce((a, b) => (b.count > a.count ? b : a), stats.hourly[0]);

  const priorityOrder = ["CRITICAL", "HIGH", "MEDIUM", "LOW"];
  const sortedPriorities = [...stats.tickets_by_priority].sort(
    (a, b) => priorityOrder.indexOf(a.key) - priorityOrder.indexOf(b.key),
  );

  return (
    <div className="space-y-5">
      {/* Yuqori sarlavha */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#662D91] to-[#4C1D73] text-white shadow-md shadow-[#662D91]/25">
            <svg viewBox="0 0 24 24" className="h-5 w-5 text-[#FFCC00]" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 13h8V3H3v10zm10 8h8V11h-8v10zM3 21h8v-6H3v6zm10-18v6h8V3h-8z" />
            </svg>
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">Boshqaruv paneli</h1>
            <p className="text-xs text-slate-500">
              VaksinaMed IT qo&apos;llab-quvvatlash markazi — real vaqt statistikasi
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {error && <span className="text-xs font-medium text-rose-600">Xatolik: {error}</span>}
          <span className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50/80 px-3 py-1.5 text-xs font-semibold text-emerald-700">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
            </span>
            Jonli {updatedAt ? `· ${formatTime(updatedAt.toISOString())}` : ""}
          </span>
        </div>
      </div>

      {/* 6 ta KPI karta */}
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <KpiCard
          label="Bugun murojaat"
          value={stats.people_today}
          hint={`Bugun ${stats.conversations_today} ta suhbat`}
          href="/conversations"
          tone="purple"
          icon={ICON.users}
        />
        <KpiCard
          label="Jami suhbatlar"
          value={stats.conversations_total}
          hint={`${stats.conversations_open} tasi ochiq`}
          href="/conversations"
          tone="blue"
          icon={ICON.chat}
        />
        <KpiCard
          label="AI / Operator"
          value={`${stats.ai_enabled} / ${stats.operator_mode}`}
          hint={`AI ${aiShare}% · Operator ${100 - aiShare}%`}
          href="/conversations"
          tone="green"
          icon={ICON.spark}
        />
        <KpiCard
          label="Ochiq murojaatlar"
          value={stats.tickets_open}
          hint={`${stats.tickets_in_progress} tasi jarayonda`}
          href="/tickets"
          tone="amber"
          icon={ICON.ticket}
        />
        <KpiCard
          label="Shoshilinch"
          value={stats.tickets_critical_open}
          hint="Darhol e'tibor talab"
          href="/tickets"
          tone="red"
          icon={ICON.alert}
        />
        <KpiCard
          label="Bugun hal qilingan"
          value={stats.tickets_resolved_today}
          hint={`O'rtacha: ${formatDuration(stats.avg_resolution_minutes)}`}
          href="/tickets"
          tone="green"
          icon={ICON.check}
        />
      </div>

      {/* 7 kunlik dinamika + Murojaatlar holati (Donut) */}
      <div className="grid gap-5 lg:grid-cols-3">
        <Panel
          title="So'nggi 7 kunlik dinamika"
          subtitle="Kunlik suhbatlar va murojaatlar taqqoslanishi"
          className="lg:col-span-2"
          badge={
            <div className="flex items-center gap-3 text-[11px] font-medium text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#662D91]" /> Suhbatlar
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#FFCC00]" /> Murojaatlar
              </span>
            </div>
          }
        >
          <DailyChart data={stats.daily} />
        </Panel>

        <Panel title="Murojaatlar holati" subtitle="Barcha murojaatlar taqsimoti">
          <DonutChart
            items={stats.tickets_by_status}
            total={stats.tickets_total}
            colorOf={(k) => STATUS_HEX[k] ?? "#94A3B8"}
            labelOf={(k) => statusLabelUz(k)}
            centerLabel="jami"
          />
        </Panel>
      </div>

      {/* Soatlar bo'yicha faollik + Muhimlik darajasi (Donut) */}
      <div className="grid gap-5 lg:grid-cols-3">
        <Panel
          title="Soatlar bo'yicha faollik"
          subtitle="So'nggi 30 kun, Toshkent vaqti bo'yicha"
          className="lg:col-span-2"
          badge={
            peakHour && peakHour.count > 0 ? (
              <span className="rounded-lg bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200/80">
                Eng faol: {pad(peakHour.hour)}:00–{pad((peakHour.hour + 1) % 24)}:00 ({peakHour.count})
              </span>
            ) : null
          }
        >
          <HourlyChart data={stats.hourly} />
        </Panel>

        <Panel title="Muhimlik darajasi" subtitle="Murojaatlar ustuvorligi bo'yicha">
          <DonutChart
            items={sortedPriorities}
            total={stats.tickets_total}
            colorOf={(k) => PRIORITY_HEX[k] ?? "#94A3B8"}
            labelOf={(k) => priorityLabelUz(k)}
            centerLabel="murojaat"
          />
        </Panel>
      </div>

      {/* Kategoriyalar + Eng faol filiallar */}
      <div className="grid gap-5 lg:grid-cols-3">
        <Panel title="Murojaat kategoriyalari" subtitle="Qaysi sohada ko'p muammo chiqmoqda">
          <CategoryBars items={stats.tickets_by_category} total={stats.tickets_total} />
        </Panel>

        <Panel
          title="Eng faol filiallar"
          subtitle="Suhbatlar soni bo'yicha top 8 filial"
          className="lg:col-span-2"
        >
          <BranchList items={stats.top_branches} />
        </Panel>
      </div>
    </div>
  );
}
