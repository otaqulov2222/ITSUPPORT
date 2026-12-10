"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import type { Conversation } from "@/lib/types";
import { branchLabel, formatDateTime, formatTime, statusLabelUz, timeAgo } from "@/lib/format";
import { downloadCsv } from "@/lib/csv";
import { Badge, Empty, ErrorBox, Spinner, statusTone } from "@/components/ui";

type Filter = "ALL" | "TODAY" | "OPEN" | "AI_OFF";
type SortKey = "created" | "last" | "messages" | "name";
type SortDir = "asc" | "desc";

const PAGE_SIZE = 25;

function isToday(iso: string | null | undefined) {
  if (!iso) return false;
  const d = new Date(iso);
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

function initials(name: string | null | undefined) {
  return (name || "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

function sortValue(c: Conversation, key: SortKey): number | string {
  switch (key) {
    case "created":
      return new Date(c.created_at).getTime();
    case "last":
      return new Date(c.last_message_at ?? c.created_at).getTime();
    case "messages":
      return c.message_count ?? 0;
    case "name":
      return (c.employee_name || "").toLowerCase();
  }
}

function SortHeader({
  label,
  sortKey,
  current,
  dir,
  onSort,
  align = "left",
}: {
  label: string;
  sortKey: SortKey;
  current: SortKey;
  dir: SortDir;
  onSort: (k: SortKey) => void;
  align?: "left" | "center" | "right";
}) {
  const active = current === sortKey;
  const alignCls = align === "center" ? "text-center" : align === "right" ? "text-right" : "text-left";
  return (
    <th className={`th whitespace-nowrap ${alignCls}`}>
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={`inline-flex items-center gap-1 uppercase tracking-wider transition hover:text-brand-700 ${
          active ? "text-brand-700" : ""
        }`}
      >
        {label}
        <span className={`text-[10px] ${active ? "opacity-100" : "opacity-30"}`}>
          {active && dir === "asc" ? "▲" : "▼"}
        </span>
      </button>
    </th>
  );
}

export default function ConversationsPage() {
  const [items, setItems] = useState<Conversation[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastSync, setLastSync] = useState<Date | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("ALL");
  const [branchFilter, setBranchFilter] = useState<string>("ALL");
  const [sortKey, setSortKey] = useState<SortKey>("last");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [page, setPage] = useState(1);

  // Barchaga xabar yuborish modali
  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [broadcastText, setBroadcastText] = useState("");
  const [broadcastBusy, setBroadcastBusy] = useState(false);
  const [broadcastErr, setBroadcastErr] = useState<string | null>(null);
  const [broadcastResult, setBroadcastResult] = useState<{
    total: number;
    sent: number;
    failed: number;
  } | null>(null);

  useEffect(() => {
    const load = () =>
      api
        .conversations(200)
        .then((c) => {
          setItems(c);
          setError(null);
          setLastSync(new Date());
        })
        .catch((e: Error) => setError(e.message));
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, []);

  // Filtr yoki qidiruv o'zgarganda birinchi sahifaga qaytamiz
  useEffect(() => {
    setPage(1);
  }, [filter, branchFilter, query, sortKey, sortDir]);

  async function onBroadcast(e: React.FormEvent) {
    e.preventDefault();
    const body = broadcastText.trim();
    if (!body || broadcastBusy) return;
    setBroadcastBusy(true);
    setBroadcastErr(null);
    setBroadcastResult(null);
    try {
      const res = await api.broadcast(body);
      setBroadcastResult(res);
      setBroadcastText("");
    } catch (err) {
      setBroadcastErr((err as Error).message);
    } finally {
      setBroadcastBusy(false);
    }
  }

  const counts = useMemo(() => {
    const list = items ?? [];
    return {
      all: list.length,
      today: list.filter((c) => isToday(c.last_message_at ?? c.created_at)).length,
      open: list.filter((c) => c.status.toUpperCase() === "OPEN").length,
      aiOff: list.filter((c) => !c.ai_enabled).length,
    };
  }, [items]);

  const branches = useMemo(() => {
    const map = new Map<string, string>();
    (items ?? []).forEach((c) => {
      if (c.branch_id) map.set(c.branch_id, branchLabel(c.branch_code, c.branch_name));
    });
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [items]);

  const filtered = useMemo(() => {
    if (!items) return [];
    const q = query.trim().toLowerCase();
    const list = items.filter((c) => {
      if (filter === "TODAY" && !isToday(c.last_message_at ?? c.created_at)) return false;
      if (filter === "OPEN" && c.status.toUpperCase() !== "OPEN") return false;
      if (filter === "AI_OFF" && c.ai_enabled) return false;
      if (branchFilter !== "ALL" && c.branch_id !== branchFilter) return false;
      if (!q) return true;
      return (
        (c.employee_name || "").toLowerCase().includes(q) ||
        (c.employee_phone || "").toLowerCase().includes(q) ||
        branchLabel(c.branch_code, c.branch_name).toLowerCase().includes(q) ||
        (c.topic_summary || c.subject || "").toLowerCase().includes(q)
      );
    });
    const dir = sortDir === "asc" ? 1 : -1;
    return list.sort((a, b) => {
      const va = sortValue(a, sortKey);
      const vb = sortValue(b, sortKey);
      if (va < vb) return -1 * dir;
      if (va > vb) return 1 * dir;
      return 0;
    });
  }, [items, query, filter, branchFilter, sortKey, sortDir]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  function onSort(key: SortKey) {
    if (key === sortKey) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(key === "name" ? "asc" : "desc");
    }
  }

  function exportCsv() {
    downloadCsv(
      `suhbatlar_${new Date().toISOString().slice(0, 10)}.csv`,
      ["#", "Ism familiya", "Telefon", "Filial", "Mavzu", "Xabarlar", "Rejim", "Holat", "Boshlangan", "Oxirgi xabar"],
      filtered.map((c, i) => [
        i + 1,
        c.employee_name || "",
        c.employee_phone || "",
        branchLabel(c.branch_code, c.branch_name),
        c.topic_summary || c.subject || "",
        c.message_count ?? 0,
        c.ai_enabled ? "AI" : "Operator",
        statusLabelUz(c.status),
        formatDateTime(c.created_at),
        formatDateTime(c.last_message_at ?? c.created_at),
      ]),
    );
  }

  return (
    <div className="space-y-5">
      {/* Yuqori panel */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#662D91] to-[#4C1D73] text-white shadow-sm shadow-[#662D91]/30">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 12a8 8 0 01-11.6 7.1L3 21l1.9-5.4A8 8 0 1121 12z" />
            </svg>
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">Suhbatlar</h1>
            <p className="flex items-center gap-2 text-xs text-slate-500">
              Jami {counts.all} ta · Bugun {counts.today} ta · Ochiq {counts.open} ta
              {lastSync && (
                <span className="inline-flex items-center gap-1 text-emerald-600">
                  <span className="relative flex h-1.5 w-1.5">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  </span>
                  jonli · {formatTime(lastSync.toISOString())}
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={exportCsv}
            disabled={!items || filtered.length === 0}
            className="btn-secondary py-2 text-xs"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 3v12m0 0l-4-4m4 4l4-4M4 17v3h16v-3" />
            </svg>
            CSV
          </button>
          <button
            type="button"
            onClick={() => {
              setBroadcastOpen(true);
              setBroadcastErr(null);
              setBroadcastResult(null);
            }}
            className="btn-primary py-2 text-xs"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4 text-[#FFCC00]" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z" />
            </svg>
            Barchaga xabar
          </button>
        </div>
      </div>

      {/* Filtrlar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-xl border border-purple-200/80 bg-white p-1 shadow-sm">
          {(
            [
              ["ALL", `Barchasi (${counts.all})`],
              ["TODAY", `Bugun (${counts.today})`],
              ["OPEN", `Ochiq (${counts.open})`],
              ["AI_OFF", `Operator (${counts.aiOff})`],
            ] as [Filter, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setFilter(key)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                filter === key
                  ? "bg-[#662D91] text-white shadow-sm"
                  : "text-slate-600 hover:bg-purple-50 hover:text-[#662D91]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <select
          value={branchFilter}
          onChange={(e) => setBranchFilter(e.target.value)}
          className="rounded-xl border border-purple-200/80 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-sm focus:border-[#662D91] focus:outline-none focus:ring-4 focus:ring-[#662D91]/15"
        >
          <option value="ALL">Barcha filiallar</option>
          {branches.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>

        <div className="relative ml-auto">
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
            placeholder="Ism, telefon, filial, mavzu…"
            className="w-64 rounded-xl border border-purple-200/80 bg-white py-2 pl-9 pr-3.5 text-xs text-slate-900 placeholder:text-slate-400 shadow-sm transition focus:border-[#662D91] focus:outline-none focus:ring-4 focus:ring-[#662D91]/15"
          />
        </div>
      </div>

      {error && <ErrorBox message={error} />}
      {!items && !error && <Spinner />}
      {items && (
        <div className="overflow-hidden rounded-2xl border border-purple-200/70 bg-white shadow-card">
          {filtered.length === 0 ? (
            <Empty>Suhbatlar topilmadi.</Empty>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-purple-100 bg-gradient-to-r from-[#F7F2FF] via-[#FAF7FF] to-[#FFFDF5]">
                      <th className="th w-12">#</th>
                      <SortHeader label="Ism familiya" sortKey="name" current={sortKey} dir={sortDir} onSort={onSort} />
                      <th className="th whitespace-nowrap">Telefon</th>
                      <th className="th whitespace-nowrap">Filial</th>
                      <th className="th">Chat mavzusi</th>
                      <SortHeader label="Xabar" sortKey="messages" current={sortKey} dir={sortDir} onSort={onSort} align="center" />
                      <th className="th whitespace-nowrap">AI / Holat</th>
                      <SortHeader label="Boshlangan" sortKey="created" current={sortKey} dir={sortDir} onSort={onSort} />
                      <SortHeader label="Oxirgi xabar" sortKey="last" current={sortKey} dir={sortDir} onSort={onSort} />
                      <th className="th text-right">Amal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-purple-100/60">
                    {pageRows.map((c, idx) => {
                      const rowNo = (safePage - 1) * PAGE_SIZE + idx + 1;
                      return (
                        <tr key={c.id} className="group transition hover:bg-[#FAF7FF]">
                          <td className="td font-mono text-xs text-slate-400">{rowNo}</td>
                          <td className="td whitespace-nowrap">
                            <Link href={`/conversations/${c.id}`} className="flex items-center gap-2.5">
                              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#662D91]/10 text-xs font-bold text-[#662D91] ring-1 ring-[#662D91]/15">
                                {initials(c.employee_name)}
                              </span>
                              <span className="font-semibold text-slate-900 transition group-hover:text-[#662D91]">
                                {c.employee_name || "Noma'lum xodim"}
                              </span>
                            </Link>
                          </td>
                          <td className="td whitespace-nowrap font-mono text-xs text-slate-600">
                            {c.employee_phone || "—"}
                          </td>
                          <td className="td whitespace-nowrap">
                            <span className="inline-flex items-center rounded-lg bg-[#662D91]/10 px-2.5 py-1 text-xs font-semibold text-[#522178]">
                              {branchLabel(c.branch_code, c.branch_name)}
                            </span>
                          </td>
                          <td className="td max-w-sm">
                            <Link
                              href={`/conversations/${c.id}`}
                              className="block truncate text-sm text-slate-700 transition group-hover:text-slate-900"
                              title={c.topic_summary || c.subject || ""}
                            >
                              {c.topic_summary || c.subject || "Suhbat boshlangan"}
                            </Link>
                          </td>
                          <td className="td text-center">
                            <span className="inline-flex min-w-[2rem] items-center justify-center rounded-full bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700">
                              {c.message_count ?? 0}
                            </span>
                          </td>
                          <td className="td whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <Badge tone={c.ai_enabled ? "purple" : "amber"}>
                                {c.ai_enabled ? "AI" : "Operator"}
                              </Badge>
                              <Badge tone={statusTone(c.status)}>{statusLabelUz(c.status)}</Badge>
                            </div>
                          </td>
                          <td className="td whitespace-nowrap font-mono text-xs text-slate-500">
                            {formatDateTime(c.created_at)}
                          </td>
                          <td
                            className="td whitespace-nowrap text-xs text-slate-500"
                            title={formatDateTime(c.last_message_at ?? c.created_at)}
                          >
                            {timeAgo(c.last_message_at ?? c.created_at)}
                          </td>
                          <td className="td whitespace-nowrap text-right">
                            <Link
                              href={`/conversations/${c.id}`}
                              className="inline-flex items-center gap-1 rounded-lg border border-purple-200 bg-white px-2.5 py-1 text-xs font-semibold text-[#662D91] transition hover:border-[#662D91] hover:bg-[#662D91] hover:text-white"
                            >
                              Ochish →
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Sahifalash */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-purple-100 bg-[#FCFBFF] px-5 py-3 text-xs text-slate-500">
                <span>
                  {filtered.length} ta suhbatdan{" "}
                  <span className="font-semibold text-slate-700">
                    {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filtered.length)}
                  </span>{" "}
                  ko&apos;rsatilmoqda
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={safePage <= 1}
                    className="rounded-lg border border-purple-200 bg-white px-2.5 py-1 font-semibold text-[#662D91] transition hover:bg-purple-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    ← Oldingi
                  </button>
                  <span className="px-2 font-mono">
                    {safePage} / {pageCount}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
                    disabled={safePage >= pageCount}
                    className="rounded-lg border border-purple-200 bg-white px-2.5 py-1 font-semibold text-[#662D91] transition hover:bg-purple-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Keyingi →
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* Barchaga xabar yuborish modali */}
      {broadcastOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setBroadcastOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-purple-100 bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-purple-100 bg-gradient-to-r from-[#F7F2FF] to-[#FFFDF5] px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">Barchaga xabar yuborish</h2>
                <p className="text-xs text-slate-500">
                  Botda ro&apos;yxatdan o&apos;tgan barcha xodimlarga Telegram orqali yuboriladi
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBroadcastOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-purple-100 hover:text-slate-700"
                aria-label="Yopish"
              >
                ✕
              </button>
            </div>

            <form onSubmit={onBroadcast} className="space-y-4 p-5">
              <textarea
                rows={4}
                required
                maxLength={4000}
                value={broadcastText}
                onChange={(e) => setBroadcastText(e.target.value)}
                placeholder="Barcha xodimlar uchun e'lon yoki xabarni yozing…"
                className="input resize-none"
              />

              {broadcastErr && <ErrorBox message={broadcastErr} />}

              {broadcastResult && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
                  Yuborildi: <strong>{broadcastResult.sent}</strong> / {broadcastResult.total} xodimga
                  {broadcastResult.failed > 0 && ` (${broadcastResult.failed} ta yetkazilmadi)`}
                </div>
              )}

              <div className="flex items-center justify-end gap-2">
                <button type="button" onClick={() => setBroadcastOpen(false)} className="btn-secondary">
                  Yopish
                </button>
                <button type="submit" disabled={broadcastBusy || !broadcastText.trim()} className="btn-primary">
                  {broadcastBusy ? "Yuborilmoqda…" : "Barchaga yuborish"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
