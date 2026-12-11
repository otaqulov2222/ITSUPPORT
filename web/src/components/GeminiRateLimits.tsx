"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import type { GeminiLimitModel, GeminiLimitsResponse } from "@/lib/types";

function fmtCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${Math.round(n / 1000)}K`;
  if (n >= 1_000) return `${(n / 1000).toFixed(2)}K`;
  return String(Math.round(n));
}

function fmtInt(n: number): string {
  return new Intl.NumberFormat("uz-UZ").format(Math.round(n));
}

function fmtDay(iso: string): string {
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;
}

function usageTone(value: number, limit: number): string {
  if (limit <= 0) return "bg-slate-300";
  const ratio = value / limit;
  if (ratio >= 1) return "bg-rose-500";
  if (ratio >= 0.7) return "bg-amber-500";
  return "bg-emerald-500";
}

function Meter({ value, limit }: { value: number; limit: number }) {
  const pct = limit > 0 ? Math.min(100, (value / limit) * 100) : 0;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="font-mono text-xs font-bold text-slate-900">
        {fmtCompact(value)}
        <span className="font-normal text-slate-400"> / {fmtCompact(limit)}</span>
      </div>
      <div className="h-1.5 w-28 overflow-hidden rounded-full bg-slate-100">
        <div
          className={`h-full rounded-full transition-all duration-500 ${usageTone(value, limit)}`}
          style={{ width: `${value > 0 ? Math.max(pct, 3) : 0}%` }}
        />
      </div>
    </div>
  );
}

function MiniBars({
  title,
  subtitle,
  values,
  dates,
  limit,
  color,
  unit,
}: {
  title: string;
  subtitle: string;
  values: number[];
  dates: string[];
  limit: number;
  color: string;
  unit: string;
}) {
  const W = 420;
  const H = 150;
  const PAD_X = 8;
  const PAD_T = 10;
  const PAD_B = 20;
  const innerH = H - PAD_T - PAD_B;
  const max = Math.max(limit, ...values, 1);
  const n = Math.max(values.length, 1);
  const slot = (W - PAD_X * 2) / n;
  const barW = Math.max(3, slot * 0.62);
  const yOf = (v: number) => PAD_T + innerH - (v / max) * innerH;

  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-xs font-bold text-slate-800">{title}</div>
          <div className="text-[11px] text-slate-500">{subtitle}</div>
        </div>
        <div className="shrink-0 text-right text-[11px] text-slate-500">
          Limit <b className="font-mono text-rose-600">{limit > 0 ? fmtCompact(limit) : "—"}</b>
          <div className="text-[10px] text-slate-400">{unit}</div>
        </div>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-3 h-36 w-full" role="img" aria-label={title}>
        {[0, 0.5, 1].map((f) => (
          <line
            key={f}
            x1={PAD_X}
            x2={W - PAD_X}
            y1={PAD_T + innerH * (1 - f)}
            y2={PAD_T + innerH * (1 - f)}
            stroke="#e2e8f0"
            strokeWidth={1}
          />
        ))}
        {values.map((v, i) => {
          const h = (v / max) * innerH;
          const x = PAD_X + i * slot + (slot - barW) / 2;
          return (
            <rect
              key={dates[i] ?? i}
              x={x}
              y={PAD_T + innerH - h}
              width={barW}
              height={v > 0 ? Math.max(h, 1) : 0}
              rx={2}
              fill={color}
            >
              <title>
                {dates[i]}: {fmtInt(v)} {unit}
              </title>
            </rect>
          );
        })}
        {limit > 0 ? (
          <line
            x1={PAD_X}
            x2={W - PAD_X}
            y1={yOf(limit)}
            y2={yOf(limit)}
            stroke="#e11d48"
            strokeWidth={1.5}
            strokeDasharray="5 4"
          />
        ) : null}
        {dates.length > 0 ? (
          <>
            <text x={PAD_X} y={H - 4} fontSize="10" fill="#64748b">
              {fmtDay(dates[0])}
            </text>
            <text x={W - PAD_X} y={H - 4} textAnchor="end" fontSize="10" fill="#64748b">
              {fmtDay(dates[dates.length - 1])}
            </text>
          </>
        ) : null}
      </svg>
    </div>
  );
}

function ModelRow({
  m,
  active,
  onSelect,
}: {
  m: GeminiLimitModel;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <tr
      onClick={onSelect}
      className={`cursor-pointer transition ${active ? "bg-sky-50/70" : "hover:bg-slate-50/80"} ${
        m.used_by_bot ? "" : "opacity-75"
      }`}
    >
      <td className="px-5 py-3.5 align-top">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-slate-900">{m.label}</span>
          {m.used_by_bot ? (
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200">
              bot ishlatadi
            </span>
          ) : null}
        </div>
        <div className="mt-0.5 font-mono text-[11px] text-slate-500">{m.model}</div>
        <div className="mt-0.5 text-[11px] text-slate-400">{m.category}</div>
      </td>
      <td className="px-4 py-3.5 align-top">
        <Meter value={m.rpm_peak} limit={m.rpm_limit} />
      </td>
      <td className="px-4 py-3.5 align-top">
        <Meter value={m.tpm_peak} limit={m.tpm_limit} />
      </td>
      <td className="px-4 py-3.5 align-top">
        <Meter value={m.rpd_peak} limit={m.rpd_limit} />
      </td>
      <td className="px-5 py-3.5 align-top text-right">
        <div className="font-mono text-sm font-bold text-slate-900">{fmtInt(m.requests_window)}</div>
        <div className="text-[11px] text-slate-500">
          {fmtCompact(m.input_tokens_window)} input token
        </div>
      </td>
    </tr>
  );
}

export default function GeminiRateLimits() {
  const [data, setData] = useState<GeminiLimitsResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.geminiLimits();
      setData(res);
      setErr(null);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Ma'lumot yuklanmadi");
    }
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, 60000);
    return () => clearInterval(id);
  }, [load]);

  const models = useMemo(() => data?.models ?? [], [data]);
  const defaultModel = useMemo(
    () => models.find((m) => m.used_by_bot)?.model ?? models[0]?.model ?? null,
    [models]
  );
  const activeModel = selected ?? defaultModel;
  const current = models.find((m) => m.model === activeModel) ?? null;

  if (!data) {
    if (err) {
      return (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">
          Gemini limit jadvali yuklanmadi: {err}
        </div>
      );
    }
    return <div className="h-40 animate-pulse rounded-2xl bg-slate-100" />;
  }

  const dates = current ? current.daily.map((d) => d.date) : [];

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
      <div className="border-b border-slate-100 px-5 py-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Gemini API limitlari — AI Studio ko'rinishida
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Oxirgi {data.window_days} kun, har model bo'yicha eng yuqori cho'qqi (peak) va bepul limit.
              Kun chegarasi: Pacific vaqti (yarim tun).
            </p>
          </div>
          <span className="rounded-full bg-sky-50 px-3 py-1 text-[11px] font-semibold text-sky-700 ring-1 ring-sky-200">
            {data.window_start.slice(5).replace("-", ".")} – {data.window_end.slice(5).replace("-", ".")}
          </span>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead>
            <tr className="bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <th className="px-5 py-3">Model</th>
              <th className="px-4 py-3">RPM (daqiqa)</th>
              <th className="px-4 py-3">TPM (input/daqiqa)</th>
              <th className="px-4 py-3">RPD (kun)</th>
              <th className="px-5 py-3 text-right">28 kunda</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {models.map((m) => (
              <ModelRow
                key={m.model}
                m={m}
                active={m.model === activeModel}
                onSelect={() => setSelected(m.model)}
              />
            ))}
          </tbody>
        </table>
      </div>

      {current ? (
        <div className="border-t border-slate-100 bg-slate-50/50 p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-bold text-slate-800">
              {current.label} — kunlik grafiklar
              <span className="ml-2 font-mono text-[11px] font-normal text-slate-500">{current.model}</span>
            </div>
            <span className="text-[11px] text-slate-500">Qizil chiziq = bepul limit</span>
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <MiniBars
              title="Kunlik so'rovlar (RPD)"
              subtitle="Pacific kun bo'yicha jami so'rov"
              values={current.daily.map((d) => d.requests)}
              dates={dates}
              limit={current.rpd_limit}
              color="#0ea5e9"
              unit="so'rov/kun"
            />
            <MiniBars
              title="Eng yuqori RPM (kunlik)"
              subtitle="Kun ichidagi eng band daqiqadagi so'rovlar"
              values={current.daily.map((d) => d.peak_rpm)}
              dates={dates}
              limit={current.rpm_limit}
              color="#6366f1"
              unit="so'rov/daqiqa"
            />
            <MiniBars
              title="Eng yuqori input TPM (kunlik)"
              subtitle="Kun ichidagi eng band daqiqadagi kiruvchi tokenlar"
              values={current.daily.map((d) => d.peak_tpm)}
              dates={dates}
              limit={current.tpm_limit}
              color="#8b5cf6"
              unit="token/daqiqa"
            />
          </div>
        </div>
      ) : null}

      <div className="border-t border-slate-100 px-5 py-3 text-[11px] leading-relaxed text-slate-500">
        <span className="font-semibold text-slate-600">Eslatma:</span> {data.note} Limitlar AI Studio →
        Rate Limit sahifasidagi Free tier qiymatlaridan olingan (2026-12-11).
      </div>
    </section>
  );
}
