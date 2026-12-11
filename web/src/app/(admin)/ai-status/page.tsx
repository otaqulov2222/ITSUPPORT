"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { AiProviderStatus, AiStatusResponse } from "@/lib/types";
import { Spinner } from "@/components/ui";
import GeminiRateLimits from "@/components/GeminiRateLimits";
import AiWorkshopScene, { type DemoFlow } from "@/components/AiWorkshopScene";

function fmtNum(n: number): string {
  return new Intl.NumberFormat("uz-UZ").format(Math.round(n));
}

function fmtTime(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("uz-UZ", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return iso;
  }
}

const THEME: Record<
  string,
  {
    topBar: string;
    ring: string;
    softBg: string;
    bar: string;
    glow: string;
    antenna: string;
    visor: string;
    badge: string;
    dot: string;
  }
> = {
  gemini: {
    topBar: "from-sky-400 via-blue-500 to-indigo-600",
    ring: "border-sky-200/80 hover:border-sky-300",
    softBg: "bg-sky-50/70",
    bar: "from-sky-500 to-indigo-600",
    glow: "shadow-sky-500/20",
    antenna: "#38bdf8",
    visor: "#0ea5e9",
    badge: "bg-sky-50 text-sky-700 ring-1 ring-sky-200/80",
    dot: "bg-sky-500",
  },
  groq: {
    topBar: "from-amber-400 via-orange-500 to-rose-500",
    ring: "border-orange-200/80 hover:border-orange-300",
    softBg: "bg-orange-50/70",
    bar: "from-orange-500 to-rose-500",
    glow: "shadow-orange-500/20",
    antenna: "#fb923c",
    visor: "#f97316",
    badge: "bg-orange-50 text-orange-700 ring-1 ring-orange-200/80",
    dot: "bg-orange-500",
  },
  cloudflare: {
    topBar: "from-amber-400 via-yellow-500 to-orange-500",
    ring: "border-amber-200/80 hover:border-amber-300",
    softBg: "bg-amber-50/70",
    bar: "from-amber-500 to-orange-500",
    glow: "shadow-amber-500/20",
    antenna: "#f59e0b",
    visor: "#d97706",
    badge: "bg-amber-50 text-amber-800 ring-1 ring-amber-200/80",
    dot: "bg-amber-500",
  },
  sambanova: {
    topBar: "from-violet-400 via-purple-500 to-fuchsia-600",
    ring: "border-purple-200/80 hover:border-purple-300",
    softBg: "bg-purple-50/70",
    bar: "from-purple-500 to-fuchsia-600",
    glow: "shadow-purple-500/20",
    antenna: "#c084fc",
    visor: "#a855f7",
    badge: "bg-purple-50 text-purple-700 ring-1 ring-purple-200/80",
    dot: "bg-purple-500",
  },
};

function RobotMascot({ id, status }: { id: string; status: AiProviderStatus["status"] }) {
  const t = THEME[id] || THEME.gemini;
  const eyeColor =
    status === "active"
      ? "#34d399"
      : status === "rate_limited"
      ? "#fbbf24"
      : status === "error"
      ? "#fb7185"
      : "#94a3b8";

  return (
    <div
      className={`relative flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-slate-900 via-slate-800 to-slate-950 shadow-lg ${t.glow}`}
    >
      <svg viewBox="0 0 64 64" className="h-13 w-13" fill="none">
        <circle cx="32" cy="7" r="6" fill={status === "active" ? t.antenna : eyeColor} opacity="0.25" />
        <line x1="32" y1="9" x2="32" y2="17" stroke="#94a3b8" strokeWidth="2.8" strokeLinecap="round" />
        <circle cx="32" cy="7" r="3.5" fill={status === "active" ? t.antenna : eyeColor} />
        <rect
          x="11"
          y="17"
          width="42"
          height="31"
          rx="10"
          fill="#1e293b"
          stroke={status === "active" ? t.visor : "#475569"}
          strokeWidth="2"
        />
        <rect x="16" y="23" width="32" height="15" rx="6" fill="#0f172a" />
        <rect x="5" y="26" width="4.5" height="12" rx="2.25" fill="#64748b" />
        <rect x="54.5" y="26" width="4.5" height="12" rx="2.25" fill="#64748b" />
        <circle cx="25" cy="30.5" r="3.8" fill={eyeColor} />
        <circle cx="39" cy="30.5" r="3.8" fill={eyeColor} />
        <circle cx="26.2" cy="29.3" r="1.2" fill="#ffffff" opacity="0.9" />
        <circle cx="40.2" cy="29.3" r="1.2" fill="#ffffff" opacity="0.9" />
        {status === "active" ? (
          <path d="M25 42.5 Q32 46.5 39 42.5" stroke="#cbd5e1" strokeWidth="2.2" strokeLinecap="round" />
        ) : status === "standby" ? (
          <line x1="26" y1="43" x2="38" y2="43" stroke="#94a3b8" strokeWidth="2.2" strokeLinecap="round" />
        ) : (
          <path d="M25 44.5 Q32 40.5 39 44.5" stroke="#fda4af" strokeWidth="2.2" strokeLinecap="round" />
        )}
        <path d="M19 56 C19 50 45 50 45 56" stroke="#475569" strokeWidth="3.5" strokeLinecap="round" />
      </svg>
      <span
        className={`absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full border-2 border-white ${
          status === "active"
            ? "bg-emerald-500"
            : status === "rate_limited"
            ? "bg-amber-400"
            : status === "error"
            ? "bg-rose-500"
            : "bg-slate-400"
        }`}
      >
        {status === "active" && (
          <span className="h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
        )}
      </span>
    </div>
  );
}

function StatusPill({ status }: { status: AiProviderStatus["status"] }) {
  const map = {
    active: {
      label: "Ishlamoqda",
      dot: "bg-emerald-500",
      cls: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200",
    },
    rate_limited: {
      label: "Limit to'lgan (429)",
      dot: "bg-amber-500",
      cls: "bg-amber-50 text-amber-700 ring-1 ring-amber-200",
    },
    error: {
      label: "Xatolik",
      dot: "bg-rose-500",
      cls: "bg-rose-50 text-rose-700 ring-1 ring-rose-200",
    },
    standby: {
      label: "Kutish rejimida",
      dot: "bg-slate-400",
      cls: "bg-slate-100 text-slate-600 ring-1 ring-slate-200",
    },
  };
  const info = map[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${info.cls}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${info.dot}`} />
      {info.label}
    </span>
  );
}

function LimitBlock({ p, t }: { p: AiProviderStatus; t: (typeof THEME)[string] }) {
  const hasLimit = p.daily_limit > 0;
  const pct = hasLimit ? Math.min(100, (p.usage_today / p.daily_limit) * 100) : 0;
  const headline =
    p.limit_kind === "requests"
      ? "Bugungi so'rovlar"
      : p.limit_kind === "neurons"
      ? "Bugungi neyron sarfi"
      : "Bugungi token sarfi";

  return (
    <div className={`mt-4 rounded-2xl border border-slate-100 p-4 ${t.softBg}`}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-semibold text-slate-600">{headline}</span>
        <span className="font-mono text-xs font-bold text-slate-900">
          {fmtNum(p.usage_today)}
          {hasLimit ? <span className="font-normal text-slate-500"> / {fmtNum(p.daily_limit)}</span> : null}
          <span className="ml-1 font-sans font-medium text-slate-500">{p.usage_unit}</span>
        </span>
      </div>

      {hasLimit ? (
        <>
          <div className="mt-2.5 h-3 w-full overflow-hidden rounded-full bg-white/90 p-0.5 shadow-inner ring-1 ring-slate-200/70">
            <div
              className={`h-full rounded-full bg-gradient-to-r transition-all duration-500 ${t.bar}`}
              style={{ width: `${Math.max(pct, p.usage_today > 0 ? 4 : 0)}%` }}
            />
          </div>
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="font-medium text-slate-600">
              Qoldiq: <b className="text-slate-900">~{fmtNum(p.remaining_est ?? 0)}</b> ({Math.round(100 - pct)}%)
            </span>
            {p.est_remaining_requests !== null ? (
              <span className="rounded-full bg-white px-2.5 py-0.5 font-semibold text-slate-800 shadow-sm ring-1 ring-slate-200/80">
                ~{fmtNum(p.est_remaining_requests)} ta so'rovga yetadi
              </span>
            ) : null}
          </div>
        </>
      ) : (
        <div className="mt-2.5 rounded-xl bg-white/80 px-3 py-2 text-[11px] font-medium text-slate-700 ring-1 ring-slate-200/70">
          <span className="font-bold">Limit noma'lum.</span>{" "}
          {p.limit_note || "Bu provayder uchun kunlik limit hali aniqlanmagan."}
        </div>
      )}

      <div className="mt-2 text-[10.5px] text-slate-500">
        <span className="font-semibold text-slate-600">Manba:</span> {p.limit_source}
        {p.limit_scope && p.limit_scope !== "hammasi" ? (
          <>
            {" "}
            • <span className="font-mono">{p.limit_scope}</span>
          </>
        ) : null}
      </div>

      {p.limit_note && hasLimit ? (
        <div className="mt-1.5 text-[10.5px] leading-snug text-slate-500">ℹ {p.limit_note}</div>
      ) : null}
    </div>
  );
}

function ProviderRobotCard({
  p,
  highlighted,
}: {
  p: AiProviderStatus;
  highlighted?: boolean;
}) {
  const t = THEME[p.id] || THEME.gemini;

  return (
    <div
      id={`provider-${p.id}`}
      className={`group relative flex flex-col justify-between overflow-hidden rounded-2xl border bg-white shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-xl ${
        highlighted
          ? "border-[#662D91] ring-4 ring-[#662D91]/15 shadow-lg"
          : t.ring
      }`}
    >
      <div className={`h-1.5 w-full bg-gradient-to-r ${t.topBar}`} />

      <div className="flex flex-1 flex-col justify-between p-5">
        <div>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3.5">
              <RobotMascot id={p.id} status={p.status} />
              <div>
                <h3 className="text-lg font-bold tracking-tight text-slate-900">{p.name}</h3>
                <p className="text-xs font-medium text-slate-500">{p.role}</p>
              </div>
            </div>
            <StatusPill status={p.status} />
          </div>

          <div className="mt-3.5 flex flex-wrap gap-1.5">
            {p.models.map((m) => (
              <span
                key={m}
                className={`rounded-lg px-2.5 py-0.5 font-mono text-[11px] font-semibold ${t.badge}`}
              >
                {m}
              </span>
            ))}
          </div>

          {p.standby_note ? (
            <div className="mt-4 rounded-2xl border border-amber-200/80 bg-amber-50/90 px-4 py-3 text-xs font-medium text-amber-800">
              ⚠ {p.standby_note}
            </div>
          ) : (
            <LimitBlock p={p} t={t} />
          )}

          <div className="mt-3.5 grid grid-cols-3 gap-2.5">
            <div className="rounded-xl border border-slate-100 bg-slate-50/60 p-2.5 text-center">
              <div className="text-[11px] font-medium text-slate-500">Bugun so'rov</div>
              <div className="mt-0.5 text-lg font-extrabold text-slate-900">
                {fmtNum(p.today_requests)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-100 bg-slate-50/60 p-2.5 text-center">
              <div className="text-[11px] font-medium text-slate-500">Tezlik</div>
              <div className="mt-0.5 text-lg font-extrabold text-slate-900">
                {p.avg_latency_ms > 0 ? `${(p.avg_latency_ms / 1000).toFixed(1)}s` : "—"}
              </div>
            </div>
            <div className="rounded-xl border border-slate-100 bg-slate-50/60 p-2.5 text-center">
              <div className="text-[11px] font-medium text-slate-500">Jami token</div>
              <div className="mt-0.5 text-lg font-extrabold text-slate-900">
                {fmtNum(p.total_tokens)}
              </div>
            </div>
          </div>
        </div>

        <div className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500">
          <div className="flex items-center justify-between">
            <span>Oxirgi muvaffaqiyatli javob</span>
            <span className="font-mono font-semibold text-slate-700">{fmtTime(p.last_ok_at)}</span>
          </div>
          {p.last_error && (
            <div className="mt-2 rounded-xl border border-rose-200/80 bg-rose-50/90 px-3 py-2 text-[11px] text-rose-800">
              <span className="font-bold">Oxirgi xato ({fmtTime(p.last_error_at)}):</span>{" "}
              {p.last_error}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function AiStatusPage() {
  const [data, setData] = useState<AiStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [flowMode, setFlowMode] = useState<DemoFlow>("auto");

  const load = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    try {
      const res = await api.aiStatus();
      setData(res);
      setErr(null);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Ma'lumot yuklanmadi");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(() => load(false), 4000);
    return () => clearInterval(id);
  }, [load]);

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Spinner />
      </div>
    );
  }

  if (err || !data) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-rose-800">
        Xatolik: {err || "Ma'lumot topilmadi"}
      </div>
    );
  }

  const { bot, providers, recent_activity, incidents } = data;

  return (
    <div className="space-y-6">
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#17072B] via-[#28104E] to-[#110520] p-6 text-white shadow-xl">
        <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-fuchsia-500/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-20 left-1/3 h-56 w-56 rounded-full bg-sky-500/15 blur-3xl" />

        <div className="relative flex flex-wrap items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-purple-100 ring-1 ring-white/15 backdrop-blur">
              <span
                className={`h-2 w-2 rounded-full ${
                  bot.status === "active"
                    ? "bg-emerald-400 animate-pulse"
                    : bot.status === "degraded"
                    ? "bg-amber-400"
                    : "bg-slate-400"
                }`}
              />
              VAKSINAMED AI MONITORING • JONLI
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight md:text-3xl">
              {bot.status === "active"
                ? "Bot barqaror ishlamoqda"
                : bot.status === "degraded"
                ? "Botda vaqtinchalik uzilishlar bor"
                : "Bot kutish rejimida"}
            </h1>
            <p className="text-sm text-purple-200/85">
              Oxirgi javob: <b className="text-white">{fmtTime(bot.last_activity_at)}</b> • Har 4
              soniyada avtomatik yangilanadi
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="rounded-2xl bg-white/10 px-4 py-3 text-center ring-1 ring-white/15 backdrop-blur">
              <div className="text-[11px] font-medium text-purple-200">Faol AI robotlar</div>
              <div className="mt-0.5 text-xl font-extrabold text-emerald-300">
                {bot.active_ai_count} / {bot.configured_ai_count}
              </div>
            </div>
            <div className="rounded-2xl bg-white/10 px-4 py-3 text-center ring-1 ring-white/15 backdrop-blur">
              <div className="text-[11px] font-medium text-purple-200">0-token qoidalar</div>
              <div className="mt-0.5 text-xl font-extrabold text-sky-300">
                {bot.playbook_rules_count} ta
              </div>
            </div>
            <div className="rounded-2xl bg-white/10 px-4 py-3 text-center ring-1 ring-white/15 backdrop-blur">
              <div className="text-[11px] font-medium text-purple-200">Bugungi javoblar</div>
              <div className="mt-0.5 text-xl font-extrabold">{fmtNum(bot.total_requests_today)}</div>
            </div>
            <div className="rounded-2xl bg-white/10 px-4 py-3 text-center ring-1 ring-white/15 backdrop-blur">
              <div className="text-[11px] font-medium text-purple-200">Bugungi xatolar</div>
              <div
                className={`mt-0.5 text-xl font-extrabold ${
                  bot.error_count_today > 0 ? "text-amber-300" : "text-emerald-300"
                }`}
              >
                {fmtNum(bot.error_count_today)}
              </div>
            </div>
            <button
              onClick={() => load(true)}
              className="inline-flex items-center gap-2 rounded-2xl bg-white px-4 py-3 text-xs font-bold text-[#1A092E] shadow-md transition hover:bg-purple-50 active:scale-95"
            >
              <svg
                viewBox="0 0 24 24"
                className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
              >
                <path d="M21 12a9 9 0 11-2.64-6.36M21 3v6h-6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Yangilash
            </button>
          </div>
        </div>
      </div>

      <AiWorkshopScene
        botStatus={bot.status}
        playbookRulesCount={bot.playbook_rules_count}
        totalRequestsToday={bot.total_requests_today}
        lastActivityAt={bot.last_activity_at}
        providers={providers}
        recentActivity={recent_activity}
        selectedId={selectedId}
        flowMode={flowMode}
        onFlowModeChange={setFlowMode}
        onSelectProvider={(id) => {
          setSelectedId((prev) => (prev === id ? null : id));
          const el = document.getElementById(`provider-${id}`);
          el?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }}
      />

      <div className="grid gap-3 md:grid-cols-2">
        <button
          type="button"
          onClick={() => setFlowMode((m) => (m === "vision" ? "auto" : "vision"))}
          className={`flex flex-wrap items-center gap-2 rounded-2xl border bg-white px-4 py-3 text-left text-xs shadow-sm transition hover:border-sky-300 ${
            flowMode === "vision" ? "border-sky-400 ring-2 ring-sky-200" : "border-slate-200/80"
          }`}
        >
          <span className="font-bold text-slate-800">📷 Rasm oqimi:</span>
          <span className="rounded-lg bg-sky-50 px-2.5 py-1 font-semibold text-sky-700 ring-1 ring-sky-200">
            1. Gemini AI (asosiy)
          </span>
          <span className="text-slate-400">→</span>
          <span className="rounded-lg bg-orange-50 px-2.5 py-1 font-semibold text-orange-700 ring-1 ring-orange-200">
            2. Groq AI (zaxira)
          </span>
        </button>
        <button
          type="button"
          onClick={() => setFlowMode((m) => (m === "text" ? "auto" : "text"))}
          className={`flex flex-wrap items-center gap-2 rounded-2xl border bg-white px-4 py-3 text-left text-xs shadow-sm transition hover:border-purple-300 ${
            flowMode === "text" ? "border-purple-400 ring-2 ring-purple-200" : "border-slate-200/80"
          }`}
        >
          <span className="font-bold text-slate-800">💬 Matn oqimi:</span>
          <span className="rounded-lg bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700 ring-1 ring-emerald-200">
            1. Katalog ({bot.playbook_rules_count} qoida, 0 token)
          </span>
          <span className="text-slate-400">→</span>
          <span className="rounded-lg bg-orange-50 px-2.5 py-1 font-semibold text-orange-700 ring-1 ring-orange-200">
            2. Groq AI
          </span>
          <span className="text-slate-400">→</span>
          <span className="rounded-lg bg-sky-50 px-2.5 py-1 font-semibold text-sky-700 ring-1 ring-sky-200">
            3. Gemini AI
          </span>
          <span className="text-slate-400">→</span>
          <span className="rounded-lg bg-amber-50 px-2.5 py-1 font-semibold text-amber-800 ring-1 ring-amber-200">
            4. Cloudflare AI
          </span>
        </button>
      </div>

      <div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900">
            Ulangan AI provayderlar va haqiqiy limitlar
          </h2>
          <span className="text-xs text-slate-500">
            Limit faqat rasmiy manbadan yoki provayder xabaridan olinadi; topilmasa «noma&apos;lum» deb ko&apos;rsatiladi
          </span>
        </div>
        <div className="grid gap-5 md:grid-cols-2 2xl:grid-cols-4">
          {providers.map((p) => (
            <ProviderRobotCard key={p.id} p={p} highlighted={selectedId === p.id} />
          ))}
        </div>
      </div>

      <GeminiRateLimits />

      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">To'xtalishlar va xatolar tarixi</h2>
            <p className="text-xs text-slate-500">
              Qaysi vaqtda, qaysi AI va nimaga ko'ra to'xtab qolgani (oxirgi 15 ta yozuv)
            </p>
          </div>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
            {incidents.length} ta yozuv
          </span>
        </div>

        {incidents.length === 0 ? (
          <div className="p-6">
            <div className="rounded-xl bg-emerald-50 p-4 text-sm font-medium text-emerald-800 ring-1 ring-emerald-200">
              Hozircha hech qanday to'xtalish yoki xatolik qayd etilmagan.
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="px-5 py-3">Vaqt</th>
                  <th className="px-4 py-3">AI provayder</th>
                  <th className="px-4 py-3">Yo'nalish</th>
                  <th className="px-4 py-3">Model</th>
                  <th className="px-5 py-3">Sababi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {incidents.map((inc) => {
                  const dot = (THEME[inc.provider] || THEME.groq).dot;
                  return (
                    <tr key={inc.id} className="transition hover:bg-slate-50/80">
                      <td className="whitespace-nowrap px-5 py-3 font-mono text-xs text-slate-600">
                        {fmtTime(inc.created_at)}
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-2 font-semibold capitalize text-slate-800">
                          <span className={`h-2 w-2 rounded-full ${dot}`} />
                          {inc.provider}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded-lg bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                          {inc.capability === "vision"
                            ? "📷 Rasm"
                            : inc.capability === "text"
                            ? "💬 Matn"
                            : inc.capability}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600">{inc.model}</td>
                      <td className="px-5 py-3">
                        <span className="inline-flex rounded-lg bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 ring-1 ring-rose-200/70">
                          {inc.reason}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
