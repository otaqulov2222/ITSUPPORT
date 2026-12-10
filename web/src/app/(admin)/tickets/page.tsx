"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { Ticket, TicketDetail, TicketEvent } from "@/lib/types";
import {
  TICKET_PRIORITY_OPTIONS,
  TICKET_STATUS_OPTIONS,
  branchLabel,
  categoryLabelUz,
  formatDateTime,
  formatDuration,
  formatTime,
  isTicketClosed,
  priorityLabelUz,
  priorityRank,
  statusLabelUz,
  waitingMinutes,
} from "@/lib/format";
import { downloadCsv } from "@/lib/csv";
import { Badge, Empty, ErrorBox, Spinner, statusTone } from "@/components/ui";

type Group = "OPEN" | "ALL" | "CLOSED";
type Sort = "urgent" | "newest" | "oldest";
type Preset = "OPEN" | "HUMAN_SUPPORT" | "IN_PROGRESS" | "CRITICAL" | "MINE" | "RESOLVED";
type Flash = { tone: "ok" | "err"; text: string } | null;

const PRIORITY_DOT: Record<string, string> = {
  CRITICAL: "bg-rose-500",
  HIGH: "bg-amber-400",
  MEDIUM: "bg-brand-500",
  LOW: "bg-slate-300",
};

const PRIORITY_TEXT: Record<string, string> = {
  CRITICAL: "text-rose-700",
  HIGH: "text-amber-700",
  MEDIUM: "text-brand-700",
  LOW: "text-slate-500",
};

function eventTitle(e: TicketEvent): string {
  switch (e.event_type) {
    case "CREATED":
      return "murojaat yaratdi";
    case "STATUS_CHANGED":
      return `holatni o'zgartirdi: ${e.from_status ? statusLabelUz(e.from_status) : "—"} → ${
        e.to_status ? statusLabelUz(e.to_status) : "—"
      }`;
    case "ASSIGNED":
      return "operatorga biriktirdi";
    case "ESCALATED":
      return "operatorga eskalatsiya qildi";
    case "PRIORITY_CHANGED":
      return "muhimlikni o'zgartirdi";
    case "NOTE":
      return "ichki izoh qoldirdi";
    case "RESOLVED":
      return "hal qilindi";
    default:
      return e.event_type.toLowerCase().replace(/_/g, " ");
  }
}

function eventDot(e: TicketEvent): string {
  if (e.event_type === "NOTE") return "bg-amber-400";
  switch ((e.to_status || "").toUpperCase()) {
    case "RESOLVED":
    case "CLOSED":
      return "bg-emerald-500";
    case "HUMAN_SUPPORT":
      return "bg-rose-500";
    case "IN_PROGRESS":
      return "bg-amber-400";
    default:
      return "bg-brand-500";
  }
}

function AgePill({ t }: { t: Ticket }) {
  if (isTicketClosed(t.status)) {
    const mins = t.resolved_at
      ? (new Date(t.resolved_at).getTime() - new Date(t.created_at).getTime()) / 60000
      : null;
    return <span className="text-xs font-medium text-emerald-700">Yechildi · {formatDuration(mins)}</span>;
  }
  const mins = waitingMinutes(t.created_at);
  const cls =
    mins > 24 * 60
      ? "bg-rose-50 text-rose-700 ring-rose-200"
      : mins > 4 * 60
        ? "bg-amber-50 text-amber-800 ring-amber-200"
        : "bg-slate-50 text-slate-600 ring-slate-200";
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${cls}`}>
      {formatDuration(mins)}
    </span>
  );
}

function PriorityLabel({ priority }: { priority: string }) {
  const key = priority.toUpperCase();
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${PRIORITY_TEXT[key] ?? "text-slate-600"}`}>
      <span className={`h-2 w-2 rounded-full ${PRIORITY_DOT[key] ?? "bg-slate-300"}`} />
      {priorityLabelUz(priority)}
    </span>
  );
}

function KpiButton({
  label,
  value,
  hint,
  tone,
  onClick,
}: {
  label: string;
  value: number;
  hint: string;
  tone: "purple" | "amber" | "red" | "green" | "blue";
  onClick: () => void;
}) {
  const bar: Record<typeof tone, string> = {
    purple: "bg-brand-600",
    amber: "bg-amber-400",
    red: "bg-rose-500",
    green: "bg-emerald-500",
    blue: "bg-sky-500",
  };
  return (
    <button
      type="button"
      onClick={onClick}
      className="card group relative overflow-hidden p-4 text-left transition hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-md"
    >
      <span className={`absolute inset-y-0 left-0 w-1 ${bar[tone]}`} />
      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-bold tabular-nums tracking-tight text-slate-900">{value}</div>
      <div className="mt-0.5 truncate text-xs text-slate-500">{hint}</div>
    </button>
  );
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
  disabled,
}: {
  value: T;
  options: { value: T; label: string; dot?: string }[];
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className="inline-flex flex-wrap gap-1 rounded-xl border border-purple-200/80 bg-white p-1 shadow-sm">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          disabled={disabled}
          onClick={() => onChange(o.value)}
          className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition disabled:opacity-50 ${
            value === o.value ? "bg-[#662D91] text-white shadow-sm" : "text-slate-600 hover:bg-purple-50 hover:text-[#662D91]"
          }`}
        >
          {o.dot && <span className={`h-2 w-2 rounded-full ${o.dot}`} />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

function TimelineItem({ e }: { e: TicketEvent }) {
  const isNote = e.event_type === "NOTE";
  return (
    <li className="relative">
      <span className={`absolute -left-[26px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-white ${eventDot(e)}`} />
      <div className="flex flex-wrap items-baseline gap-x-1.5 text-xs">
        <span className="font-semibold text-slate-800">{e.actor_name || "Tizim"}</span>
        <span className="text-slate-500">{eventTitle(e)}</span>
        <span className="ml-auto font-mono text-[10px] text-slate-400">{formatDateTime(e.created_at)}</span>
      </div>
      {e.comment && e.event_type !== "CREATED" && (
        <div
          className={`mt-1.5 whitespace-pre-line rounded-lg px-2.5 py-1.5 text-xs ${
            isNote ? "border border-amber-200 bg-amber-50 text-amber-900" : "bg-slate-50 text-slate-700"
          }`}
        >
          {e.comment}
        </div>
      )}
      <span className={`mt-1 inline-block text-[10px] ${e.visibility === "EMPLOYEE" ? "text-emerald-600" : "text-slate-400"}`}>
        {e.visibility === "EMPLOYEE" ? "Xodimga ko'rinadi" : "Faqat operatorlarga"}
      </span>
    </li>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{label}</div>
      <div className="mt-0.5 truncate text-sm text-slate-800">{children}</div>
    </div>
  );
}

export default function TicketsPage() {
  const { me } = useAuth();
  const [items, setItems] = useState<Ticket[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastSync, setLastSync] = useState<Date | null>(null);

  const [group, setGroup] = useState<Group>("OPEN");
  const [statusF, setStatusF] = useState<string>("ALL");
  const [categoryF, setCategoryF] = useState<string>("ALL");
  const [priorityF, setPriorityF] = useState<string>("ALL");
  const [mineOnly, setMineOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("urgent");

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<TicketDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<Flash>(null);
  const [comment, setComment] = useState("");
  const [notify, setNotify] = useState(true);
  const [statusDraft, setStatusDraft] = useState<string>("");
  const [note, setNote] = useState("");

  const loadList = useCallback(() => {
    return api
      .tickets(200)
      .then((list) => {
        setItems(list);
        setError(null);
        setLastSync(new Date());
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  const loadDetail = useCallback((id: string) => {
    return api
      .ticket(id)
      .then((d) => setDetail(d))
      .catch((e: Error) => setFlash({ tone: "err", text: e.message }));
  }, []);

  // Ro'yxat — har 15 soniyada yangilanadi
  useEffect(() => {
    loadList();
    const t = setInterval(loadList, 15000);
    return () => clearInterval(t);
  }, [loadList]);

  // Tanlangan murojaat tafsilotlari
  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    setDetail(null);
    loadDetail(selectedId);
    const t = setInterval(() => loadDetail(selectedId), 15000);
    return () => clearInterval(t);
  }, [selectedId, loadDetail]);

  // Esc — yon panelni yopadi
  useEffect(() => {
    if (!selectedId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedId]);

  // Xabarni bir necha soniyadan keyin yashiramiz
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 4000);
    return () => clearTimeout(t);
  }, [flash]);

  // Tafsilot yuklanganda holat tanlovini sinxronlaymiz
  useEffect(() => {
    if (detail) setStatusDraft(detail.status);
  }, [detail?.id, detail?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const kpi = useMemo(() => {
    const list = items ?? [];
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const open = list.filter((t) => !isTicketClosed(t.status));
    return {
      open: open.length,
      human: open.filter((t) => t.status.toUpperCase() === "HUMAN_SUPPORT").length,
      progress: open.filter((t) => t.status.toUpperCase() === "IN_PROGRESS").length,
      critical: open.filter((t) => priorityRank(t.priority) === 0).length,
      mine: me ? open.filter((t) => t.assigned_to === me.id).length : 0,
      resolvedToday: list.filter(
        (t) => t.resolved_at && new Date(t.resolved_at).getTime() >= startOfToday.getTime(),
      ).length,
    };
  }, [items, me]);

  const statusOptions = useMemo(() => {
    const seen = new Set((items ?? []).map((t) => t.status.toUpperCase()));
    return [...seen].sort();
  }, [items]);

  const categoryOptions = useMemo(() => {
    const seen = new Set((items ?? []).map((t) => t.category.toUpperCase()));
    return [...seen].sort((a, b) => categoryLabelUz(a).localeCompare(categoryLabelUz(b)));
  }, [items]);

  const filtered = useMemo(() => {
    if (!items) return [];
    const q = query.trim().toLowerCase();
    const list = items.filter((t) => {
      const closed = isTicketClosed(t.status);
      if (group === "OPEN" && closed) return false;
      if (group === "CLOSED" && !closed) return false;
      if (statusF !== "ALL" && t.status.toUpperCase() !== statusF) return false;
      if (categoryF !== "ALL" && t.category.toUpperCase() !== categoryF) return false;
      if (priorityF !== "ALL" && t.priority.toUpperCase() !== priorityF) return false;
      if (mineOnly && (!me || t.assigned_to !== me.id)) return false;
      if (!q) return true;
      const haystack = [
        t.public_code,
        t.title,
        t.employee_name,
        t.employee_phone,
        branchLabel(t.branch_code, t.branch_name),
        categoryLabelUz(t.category),
        t.assigned_to_name,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });

    return list.sort((a, b) => {
      const ta = new Date(a.created_at).getTime();
      const tb = new Date(b.created_at).getTime();
      if (sort === "newest") return tb - ta;
      if (sort === "oldest") return ta - tb;
      // urgent: ochiqlar oldin, so'ng muhimlik, so'ng eng eski (ko'proq kutgan) birinchi
      const ca = isTicketClosed(a.status) ? 1 : 0;
      const cb = isTicketClosed(b.status) ? 1 : 0;
      if (ca !== cb) return ca - cb;
      const pr = priorityRank(a.priority) - priorityRank(b.priority);
      if (pr !== 0) return pr;
      return ta - tb;
    });
  }, [items, group, statusF, categoryF, priorityF, mineOnly, query, sort, me]);

  function applyPreset(p: Preset) {
    setQuery("");
    setCategoryF("ALL");
    setPriorityF("ALL");
    setStatusF("ALL");
    setMineOnly(false);
    setSort("urgent");
    switch (p) {
      case "OPEN":
        setGroup("OPEN");
        break;
      case "HUMAN_SUPPORT":
        setGroup("OPEN");
        setStatusF("HUMAN_SUPPORT");
        break;
      case "IN_PROGRESS":
        setGroup("OPEN");
        setStatusF("IN_PROGRESS");
        break;
      case "CRITICAL":
        setGroup("OPEN");
        setPriorityF("CRITICAL");
        break;
      case "MINE":
        setGroup("OPEN");
        setMineOnly(true);
        break;
      case "RESOLVED":
        setGroup("CLOSED");
        break;
    }
  }

  async function runAction(fn: () => Promise<unknown>, okText: string, onOk?: () => void) {
    setBusy(true);
    setFlash(null);
    try {
      await fn();
      setFlash({ tone: "ok", text: okText });
      onOk?.();
      await Promise.all([loadList(), selectedId ? loadDetail(selectedId) : Promise.resolve()]);
    } catch (e) {
      setFlash({ tone: "err", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  function quickResolve(t: Ticket) {
    runAction(() => api.changeTicketStatus(t.id, "RESOLVED", undefined, true), `${t.public_code} hal qilindi`);
  }

  function takeIt() {
    if (!detail || !me) return;
    runAction(() => api.assignTicket(detail.id, me.id), "Murojaat sizga biriktirildi");
  }

  function setStatus(status: string) {
    if (!detail) return;
    runAction(
      () => api.changeTicketStatus(detail.id, status, comment, notify),
      `Holat yangilandi: ${statusLabelUz(status)}`,
      () => setComment(""),
    );
  }

  function setPriority(priority: string) {
    if (!detail || detail.priority.toUpperCase() === priority) return;
    runAction(() => api.changeTicketPriority(detail.id, priority), `Muhimlik: ${priorityLabelUz(priority)}`);
  }

  function addNote() {
    if (!detail || !note.trim()) return;
    runAction(
      () => api.addTicketNote(detail.id, note.trim()),
      "Izoh qo'shildi",
      () => setNote(""),
    );
  }

  function exportCsv() {
    downloadCsv(
      `murojaatlar_${new Date().toISOString().slice(0, 10)}.csv`,
      ["Kod", "Xodim", "Telefon", "Filial", "Sarlavha", "Kategoriya", "Muhimlik", "Holat", "Mas'ul", "Yaratilgan", "Hal qilingan"],
      filtered.map((t) => [
        t.public_code,
        t.employee_name || "",
        t.employee_phone || "",
        branchLabel(t.branch_code, t.branch_name),
        t.title,
        categoryLabelUz(t.category),
        priorityLabelUz(t.priority),
        statusLabelUz(t.status),
        t.assigned_to_name || "",
        formatDateTime(t.created_at),
        formatDateTime(t.resolved_at),
      ]),
    );
  }

  const statusChoices = useMemo(() => {
    const base = TICKET_STATUS_OPTIONS.map((o) => ({ value: o.value, label: o.label }));
    if (detail && !base.some((o) => o.value === detail.status.toUpperCase())) {
      base.unshift({ value: detail.status.toUpperCase(), label: statusLabelUz(detail.status) });
    }
    return base;
  }, [detail]);

  const detailClosed = detail ? isTicketClosed(detail.status) : false;
  const detailMine = !!(detail && me && detail.assigned_to === me.id);

  return (
    <div className="space-y-5">
      {/* Sarlavha */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#662D91] to-[#4C1D73] text-white shadow-sm shadow-[#662D91]/30">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 7a2 2 0 012-2h12a2 2 0 012 2v3a2 2 0 000 4v3a2 2 0 01-2 2H6a2 2 0 01-2-2v-3a2 2 0 000-4V7z" />
            </svg>
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">Murojaatlar</h1>
            <p className="mt-0.5 text-xs text-slate-500">
              AI hal qila olmagan yoki operator chaqirilgan muammolar. Qatorni bossangiz — batafsil ma&apos;lumot, tarix va
              holat boshqaruvi ochiladi.
            </p>
            {lastSync && (
              <p className="mt-1 flex items-center gap-1.5 text-[11px] text-emerald-600">
                <span className="relative flex h-1.5 w-1.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
                </span>
                jonli · {formatTime(lastSync.toISOString())}
              </p>
            )}
          </div>
        </div>
        <button type="button" onClick={exportCsv} disabled={filtered.length === 0} className="btn-secondary py-2 text-xs">
          CSV yuklab olish
        </button>
      </div>

      {/* Ko'rsatkichlar — bosilganda tegishli filtr qo'llanadi */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <KpiButton label="Ochiq" value={kpi.open} hint="Hal qilinmagan murojaatlar" tone="purple" onClick={() => applyPreset("OPEN")} />
        <KpiButton label="Operator kutilmoqda" value={kpi.human} hint="Operator javobini kutadi" tone="red" onClick={() => applyPreset("HUMAN_SUPPORT")} />
        <KpiButton label="Jarayonda" value={kpi.progress} hint="Operator ishlamoqda" tone="amber" onClick={() => applyPreset("IN_PROGRESS")} />
        <KpiButton label="Shoshilinch" value={kpi.critical} hint="Darhol e'tibor talab" tone="red" onClick={() => applyPreset("CRITICAL")} />
        <KpiButton label="Mening zimmamda" value={kpi.mine} hint="Sizga biriktirilgan" tone="blue" onClick={() => applyPreset("MINE")} />
        <KpiButton label="Bugun hal qilingan" value={kpi.resolvedToday} hint="Bugungi yechimlar" tone="green" onClick={() => applyPreset("RESOLVED")} />
      </div>

      {/* Filtrlar */}
      <div className="card flex flex-wrap items-center gap-2 p-3">
        <Segmented<Group>
          value={group}
          onChange={setGroup}
          options={[
            { value: "OPEN", label: "Ochiq" },
            { value: "ALL", label: "Hammasi" },
            { value: "CLOSED", label: "Hal qilingan" },
          ]}
        />

        <select
          value={statusF}
          onChange={(e) => setStatusF(e.target.value)}
          className="rounded-xl border border-purple-200/80 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-[#662D91] focus:outline-none focus:ring-4 focus:ring-[#662D91]/15"
        >
          <option value="ALL">Barcha holatlar</option>
          {statusOptions.map((s) => (
            <option key={s} value={s}>
              {statusLabelUz(s)}
            </option>
          ))}
        </select>

        <select
          value={categoryF}
          onChange={(e) => setCategoryF(e.target.value)}
          className="rounded-xl border border-purple-200/80 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-[#662D91] focus:outline-none focus:ring-4 focus:ring-[#662D91]/15"
        >
          <option value="ALL">Barcha kategoriyalar</option>
          {categoryOptions.map((c) => (
            <option key={c} value={c}>
              {categoryLabelUz(c)}
            </option>
          ))}
        </select>

        <select
          value={priorityF}
          onChange={(e) => setPriorityF(e.target.value)}
          className="rounded-xl border border-purple-200/80 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-[#662D91] focus:outline-none focus:ring-4 focus:ring-[#662D91]/15"
        >
          <option value="ALL">Barcha muhimliklar</option>
          {TICKET_PRIORITY_OPTIONS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={() => setMineOnly((v) => !v)}
          className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
            mineOnly ? "border-[#662D91] bg-[#662D91] text-white" : "border-purple-200/80 bg-white text-slate-700 hover:border-[#662D91]"
          }`}
        >
          Mening murojaatlarim
        </button>

        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as Sort)}
          className="rounded-xl border border-purple-200/80 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-[#662D91] focus:outline-none focus:ring-4 focus:ring-[#662D91]/15"
        >
          <option value="urgent">Avval shoshilinch</option>
          <option value="newest">Eng yangi</option>
          <option value="oldest">Eng eski</option>
        </select>

        <div className="relative ml-auto min-w-[220px] flex-1 md:flex-none">
          <svg
            viewBox="0 0 24 24"
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-3.5-3.5" />
          </svg>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Kod, ism, filial, sarlavha…"
            className="w-full rounded-xl border border-purple-200/80 bg-white py-2 pl-9 pr-3.5 text-xs text-slate-900 placeholder:text-slate-400 transition focus:border-[#662D91] focus:outline-none focus:ring-4 focus:ring-[#662D91]/15 md:w-64"
          />
        </div>
      </div>

      {flash && !selectedId && <FlashBanner flash={flash} />}
      {error && <ErrorBox message={error} />}
      {!items && !error && <Spinner />}

      {items && (
        <div className="overflow-hidden rounded-2xl border border-purple-200/70 bg-white shadow-card">
          <div className="flex items-center justify-between border-b border-purple-100 bg-[#FCFBFF] px-5 py-2.5 text-xs text-slate-500">
            <span>
              <span className="font-semibold text-slate-800">{filtered.length}</span> ta murojaat ko&apos;rsatilmoqda
              {items.length !== filtered.length && <> (jami {items.length})</>}
            </span>
            <span className="hidden sm:inline">Qatorni bosing — tafsilot oching</span>
          </div>

          {filtered.length === 0 ? (
            <Empty>Murojaatlar topilmadi.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-purple-100 bg-gradient-to-r from-[#F7F2FF] via-[#FAF7FF] to-[#FFFDF5]">
                    <th className="th w-10">#</th>
                    <th className="th whitespace-nowrap">Kod</th>
                    <th className="th">Xodim va filial</th>
                    <th className="th">Murojaat</th>
                    <th className="th whitespace-nowrap">Muhimlik</th>
                    <th className="th whitespace-nowrap">Holat</th>
                    <th className="th whitespace-nowrap">Mas&apos;ul</th>
                    <th className="th whitespace-nowrap">Yaratilgan</th>
                    <th className="th whitespace-nowrap">Kutish</th>
                    <th className="th text-right">Amal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-purple-100/60">
                  {filtered.map((t, idx) => {
                    const closed = isTicketClosed(t.status);
                    const mine = !!me && t.assigned_to === me.id;
                    const active = selectedId === t.id;
                    return (
                      <tr
                        key={t.id}
                        onClick={() => setSelectedId(t.id)}
                        className={`group cursor-pointer transition ${
                          active ? "bg-[#F3EBFF]" : "hover:bg-[#FAF7FF]"
                        }`}
                      >
                        <td className="td font-mono text-xs text-slate-400">{idx + 1}</td>
                        <td className="td whitespace-nowrap font-mono text-xs font-semibold text-[#662D91]">{t.public_code}</td>
                        <td className="td">
                          <div className="whitespace-nowrap font-semibold text-slate-900">{t.employee_name || "Noma'lum xodim"}</div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                            <span className="whitespace-nowrap rounded bg-[#662D91]/10 px-1.5 py-0.5 font-medium text-[#522178]">
                              {branchLabel(t.branch_code, t.branch_name)}
                            </span>
                            {t.employee_phone && <span className="whitespace-nowrap font-mono">{t.employee_phone}</span>}
                          </div>
                        </td>
                        <td className="td max-w-xs">
                          <div className="truncate font-semibold text-slate-900" title={t.title}>
                            {t.title}
                          </div>
                          <div className="mt-1">
                            <Badge tone="purple">{categoryLabelUz(t.category)}</Badge>
                          </div>
                        </td>
                        <td className="td whitespace-nowrap">
                          <PriorityLabel priority={t.priority} />
                        </td>
                        <td className="td whitespace-nowrap">
                          <Badge tone={statusTone(t.status)}>{statusLabelUz(t.status)}</Badge>
                        </td>
                        <td className="td whitespace-nowrap text-xs">
                          {t.assigned_to_name ? (
                            <span className={mine ? "font-semibold text-[#662D91]" : "text-slate-700"}>
                              {mine ? "Siz" : t.assigned_to_name}
                            </span>
                          ) : (
                            <span className="italic text-slate-400">Biriktirilmagan</span>
                          )}
                        </td>
                        <td className="td whitespace-nowrap font-mono text-xs text-slate-500">{formatDateTime(t.created_at)}</td>
                        <td className="td whitespace-nowrap">
                          <AgePill t={t} />
                        </td>
                        <td className="td whitespace-nowrap text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {!closed && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  quickResolve(t);
                                }}
                                className="inline-flex items-center rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                              >
                                Hal qilindi
                              </button>
                            )}
                            <span className="inline-flex items-center rounded-lg border border-purple-200 bg-white px-2.5 py-1 text-xs font-semibold text-[#662D91] transition group-hover:border-[#662D91] group-hover:bg-[#662D91] group-hover:text-white">
                              Ochish
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Yon panel: murojaat tafsiloti */}
      {selectedId && (
        <div className="fixed inset-0 z-40 flex justify-end">
          <div className="absolute inset-0 bg-slate-900/30 backdrop-blur-[2px]" onClick={() => setSelectedId(null)} />
          <aside className="relative flex h-full w-full max-w-[540px] flex-col bg-white shadow-2xl">
            {/* Sarlavha */}
            <div className="border-b border-purple-100 bg-gradient-to-r from-[#F7F2FF] to-[#FFFDF5] px-5 py-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  {detail ? (
                    <>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-[#662D91]">{detail.public_code}</span>
                        <button
                          type="button"
                          onClick={() => navigator.clipboard?.writeText(detail.public_code)}
                          className="rounded px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 hover:bg-white hover:text-[#662D91]"
                          title="Kodni nusxalash"
                        >
                          nusxa
                        </button>
                      </div>
                      <h2 className="mt-1 text-base font-bold leading-snug text-slate-900">{detail.title}</h2>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <Badge tone={statusTone(detail.status)}>{statusLabelUz(detail.status)}</Badge>
                        <PriorityLabel priority={detail.priority} />
                        <Badge tone="purple">{categoryLabelUz(detail.category)}</Badge>
                      </div>
                    </>
                  ) : (
                    <div className="h-14 w-64 animate-pulse rounded-lg bg-purple-100/60" />
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-white hover:text-slate-700"
                  aria-label="Yopish"
                  title="Yopish (Esc)"
                >
                  ✕
                </button>
              </div>
            </div>

            {flash && <div className="px-5 pt-4"><FlashBanner flash={flash} /></div>}

            {!detail ? (
              <Spinner />
            ) : (
              <>
                <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
                  {/* Tezkor amallar */}
                  <section className="flex flex-wrap gap-2">
                    {!detailMine && !detailClosed && (
                      <button type="button" disabled={busy || !me} onClick={takeIt} className="btn-primary py-2 text-xs">
                        Mening zimmamga olish
                      </button>
                    )}
                    {detailMine && !detailClosed && (
                      <span className="inline-flex items-center rounded-xl bg-[#662D91]/10 px-3 py-2 text-xs font-semibold text-[#522178]">
                        Siz mas&apos;ulsiz
                      </span>
                    )}
                    {detail.conversation_id && (
                      <Link
                        href={`/conversations/${detail.conversation_id}`}
                        className="btn-secondary py-2 text-xs"
                      >
                        Suhbatga o&apos;tish →
                      </Link>
                    )}
                  </section>

                  {/* Ma'lumotlar */}
                  <section className="grid grid-cols-2 gap-x-5 gap-y-4 rounded-2xl border border-purple-100 bg-[#FCFBFF] p-4">
                    <Field label="Xodim">{detail.employee_name || "—"}</Field>
                    <Field label="Telefon">
                      {detail.employee_phone ? (
                        <a href={`tel:${detail.employee_phone}`} className="font-mono text-[#662D91] hover:underline">
                          {detail.employee_phone}
                        </a>
                      ) : (
                        "—"
                      )}
                    </Field>
                    <Field label="Filial">{branchLabel(detail.branch_code, detail.branch_name)}</Field>
                    <Field label="Mas'ul operator">{detail.assigned_to_name || "Biriktirilmagan"}</Field>
                    <Field label="Yaratilgan">{formatDateTime(detail.created_at)}</Field>
                    <Field label={detailClosed ? "Yechildi" : "Kutish"}>
                      {detailClosed
                        ? formatDateTime(detail.resolved_at)
                        : formatDuration(waitingMinutes(detail.created_at))}
                    </Field>
                  </section>

                  {/* Muammo tavsifi */}
                  <section>
                    <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">Muammo tavsifi</h3>
                    <div className="whitespace-pre-line rounded-xl bg-slate-50 px-4 py-3 text-sm leading-relaxed text-slate-700">
                      {detail.description || detail.title}
                    </div>
                    {detail.ai_diagnosis && (
                      <div className="mt-3 rounded-xl border border-brand-100 bg-brand-50/60 px-4 py-3 text-xs leading-relaxed text-brand-900">
                        <div className="mb-1 font-semibold">AI tashxisi</div>
                        <div className="whitespace-pre-line">{detail.ai_diagnosis}</div>
                      </div>
                    )}
                  </section>

                  {/* Muhimlik */}
                  <section>
                    <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">Muhimlik</h3>
                    <Segmented<string>
                      value={detail.priority.toUpperCase()}
                      disabled={busy}
                      onChange={setPriority}
                      options={TICKET_PRIORITY_OPTIONS.map((p) => ({
                        value: p.value,
                        label: p.label,
                        dot: PRIORITY_DOT[p.value],
                      }))}
                    />
                  </section>

                  {/* Holat boshqaruvi */}
                  <section className="space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Holatni o&apos;zgartirish</h3>
                    <textarea
                      rows={2}
                      maxLength={1000}
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      placeholder="Xodimga yuboriladigan izoh (ixtiyoriy). Masalan: Router qayta ulandi, endi ishlayapti."
                      className="input resize-none text-sm"
                    />
                    <label className="flex items-center gap-2 text-xs text-slate-600">
                      <input
                        type="checkbox"
                        checked={notify}
                        onChange={(e) => setNotify(e.target.checked)}
                        className="h-4 w-4 rounded border-purple-300 text-[#662D91] focus:ring-[#662D91]"
                      />
                      Xodimga Telegram orqali xabar yuborilsin
                    </label>

                    <div className="grid grid-cols-2 gap-2">
                      {!detailClosed ? (
                        <>
                          <button type="button" disabled={busy} onClick={() => setStatus("RESOLVED")} className="rounded-xl bg-emerald-600 px-3 py-2.5 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50">
                            ✓ Hal qilindi
                          </button>
                          <button type="button" disabled={busy} onClick={() => setStatus("IN_PROGRESS")} className="rounded-xl bg-amber-400 px-3 py-2.5 text-xs font-semibold text-amber-950 transition hover:bg-amber-500 disabled:opacity-50">
                            🔧 Jarayonda
                          </button>
                          <button type="button" disabled={busy} onClick={() => setStatus("WAITING_FOR_EMPLOYEE")} className="rounded-xl border border-orange-200 bg-orange-50 px-3 py-2.5 text-xs font-semibold text-orange-800 transition hover:bg-orange-100 disabled:opacity-50">
                            ⏳ Xodimdan javob kutish
                          </button>
                          <button type="button" disabled={busy} onClick={() => setStatus("HUMAN_SUPPORT")} className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50">
                            👤 Operator kutilmoqda
                          </button>
                        </>
                      ) : (
                        <button type="button" disabled={busy} onClick={() => setStatus("REOPENED")} className="col-span-2 rounded-xl bg-sky-600 px-3 py-2.5 text-xs font-semibold text-white transition hover:bg-sky-700 disabled:opacity-50">
                          ↩ Qayta ochish
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <select
                        value={statusDraft}
                        onChange={(e) => setStatusDraft(e.target.value)}
                        className="flex-1 rounded-xl border border-purple-200/80 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-[#662D91] focus:outline-none focus:ring-4 focus:ring-[#662D91]/15"
                      >
                        {statusChoices.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={busy || statusDraft === detail.status.toUpperCase()}
                        onClick={() => setStatus(statusDraft)}
                        className="btn-secondary py-2 text-xs"
                      >
                        Qo&apos;llash
                      </button>
                    </div>
                  </section>

                  {/* Tarix */}
                  <section>
                    <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">
                      Tarix <span className="font-normal normal-case text-slate-400">({detail.events.length})</span>
                    </h3>
                    <ol className="ml-1.5 space-y-5 border-l-2 border-purple-100 pl-5">
                      {[...detail.events].reverse().map((e) => (
                        <TimelineItem key={e.id} e={e} />
                      ))}
                    </ol>
                  </section>
                </div>

                {/* Ichki izoh */}
                <div className="border-t border-purple-100 bg-white p-4">
                  <textarea
                    rows={2}
                    maxLength={2000}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Ichki izoh (xodimga ko'rinmaydi)…"
                    className="input resize-none text-sm"
                  />
                  <div className="mt-2 flex items-center justify-between">
                    <span className="text-[11px] text-slate-400">Faqat operatorlar ko&apos;radi</span>
                    <button type="button" disabled={busy || !note.trim()} onClick={addNote} className="btn-primary py-2 text-xs">
                      Izoh qo&apos;shish
                    </button>
                  </div>
                </div>
              </>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}

function FlashBanner({ flash }: { flash: NonNullable<Flash> }) {
  return (
    <div
      className={`rounded-xl border px-4 py-2.5 text-sm font-medium ${
        flash.tone === "ok"
          ? "border-emerald-200 bg-emerald-50 text-emerald-800"
          : "border-rose-200 bg-rose-50 text-rose-700"
      }`}
    >
      {flash.text}
    </div>
  );
}
