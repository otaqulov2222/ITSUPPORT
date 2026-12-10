"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { API_URL, api, tokenStore } from "@/lib/api";
import type { ConversationDetail, Message } from "@/lib/types";
import { formatDateTime } from "@/lib/format";
import { Badge, ErrorBox, Spinner, statusTone } from "@/components/ui";

const QUICK_REPLIES = [
  "Assalomu alaykum! Qanday yordam bera olaman?",
  "Hozir tekshirib ko'raman, biroz kuting.",
  "Iltimos, AnyDesk raqamingizni yuboring.",
  "Ekrandagi xatoning rasmini yubora olasizmi?",
  "Muammo hal bo'ldimi? Tekshirib ko'ring.",
  "Rahmat! Yana savol bo'lsa murojaat qiling.",
];

const SENDER_LABEL: Record<string, string> = {
  EMPLOYEE: "Xodim",
  USER: "Xodim",
  AI: "AI yordamchi",
  BOT: "AI yordamchi",
  ADMIN: "Operator",
  SYSTEM: "Tizim",
};

function attachmentUrl(attachmentId: string): string {
  const tok = tokenStore.access ?? "";
  return `${API_URL}/conversations/attachments/${attachmentId}?token=${encodeURIComponent(tok)}`;
}

function isImageAttachment(mime: string | null, kind: string, name: string | null): boolean {
  if (mime && mime.startsWith("image/")) return true;
  if (["IMAGE", "PHOTO"].includes((kind || "").toUpperCase())) return true;
  return Boolean(name && /\.(png|jpe?g|webp|gif)$/i.test(name));
}

function isAudioAttachment(mime: string | null, kind: string): boolean {
  if (mime && mime.startsWith("audio/")) return true;
  return ["VOICE", "AUDIO"].includes((kind || "").toUpperCase());
}

function Bubble({ m, onPreview }: { m: Message; onPreview: (url: string, name: string) => void }) {
  const type = m.sender_type.toUpperCase();
  const isStaff = type === "EMPLOYEE" || type === "USER";
  const isAi = type === "AI" || type === "BOT";
  const isSystem = type === "SYSTEM";

  if (isSystem) {
    return (
      <div className="my-2 text-center text-xs text-slate-400">
        <span className="rounded-full bg-purple-100/60 px-3 py-1">
          {m.content_text} · {formatDateTime(m.created_at)}
        </span>
      </div>
    );
  }

  const style = isStaff
    ? "bg-white border border-purple-100 text-slate-800 shadow-sm"
    : isAi
      ? "bg-[#220C3D] text-purple-50 shadow-sm"
      : "bg-gradient-to-r from-brand-700 to-brand-600 text-white shadow-sm";

  return (
    <div className={`flex ${isStaff ? "justify-start" : "justify-end"}`}>
      <div className="max-w-[78%]">
        <div className={`mb-1 text-[11px] font-medium text-slate-500 ${isStaff ? "" : "text-right"}`}>
          {SENDER_LABEL[type] ?? m.sender_type} · {formatDateTime(m.created_at)}
        </div>
        <div className={`whitespace-pre-wrap break-words rounded-2xl px-4 py-3 text-sm leading-relaxed ${style}`}>
          {m.content_text || <em className="opacity-70">[{m.content_type}]</em>}
          {m.attachments.length > 0 && (
            <div className={`mt-2.5 space-y-2 border-t pt-2.5 ${isStaff ? "border-purple-100" : "border-white/20"}`}>
              {m.attachments.map((a) => {
                const url = attachmentUrl(a.id);
                if (isImageAttachment(a.mime_type, a.kind, a.original_name)) {
                  return (
                    <div key={a.id} className="space-y-1">
                      <button
                        type="button"
                        onClick={() => onPreview(url, a.original_name || "Rasm")}
                        className="group relative block overflow-hidden rounded-xl border border-purple-200/70 bg-slate-100 text-left"
                      >
                        <img
                          src={url}
                          alt={a.original_name || "Rasm"}
                          className="max-h-64 w-auto max-w-full rounded-xl object-contain transition group-hover:opacity-95"
                        />
                        <span className="absolute bottom-2 right-2 rounded-md bg-black/60 px-2 py-0.5 text-[11px] font-medium text-white opacity-0 transition group-hover:opacity-100">
                          Kattalashtirish
                        </span>
                      </button>
                    </div>
                  );
                }
                if (isAudioAttachment(a.mime_type, a.kind)) {
                  return (
                    <audio key={a.id} controls src={url} className="h-9 max-w-full" />
                  );
                }
                return (
                  <a
                    key={a.id}
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-medium underline opacity-90 hover:opacity-100"
                  >
                    📎 {a.original_name || a.kind}
                    {a.is_quarantined && " (karantinda)"}
                  </a>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function ConversationDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [conv, setConv] = useState<ConversationDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [preview, setPreview] = useState<{ url: string; name: string } | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const lastCount = useRef(0);

  const load = useCallback(async () => {
    try {
      const data = await api.conversation(id);
      setConv(data);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);

  useEffect(() => {
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    const n = conv?.messages.length ?? 0;
    if (n !== lastCount.current) {
      lastCount.current = n;
      endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [conv]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setActionError(null);
    try {
      await api.reply(id, body);
      setText("");
      await load();
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setSending(false);
    }
  }

  async function toggleAi() {
    if (!conv) return;
    setToggling(true);
    setActionError(null);
    try {
      const updated = await api.setAi(id, !conv.ai_enabled);
      setConv({ ...conv, ...updated });
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setToggling(false);
    }
  }

  if (error && !conv) {
    return (
      <div className="space-y-4">
        <Link href="/conversations" className="text-sm font-medium text-brand-700 hover:underline">
          ← Suhbatlar
        </Link>
        <ErrorBox message={error} />
      </div>
    );
  }
  if (!conv) return <Spinner />;

  const messages = [...conv.messages].sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
  );

  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col">
      <Link href="/conversations" className="mb-3 inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:text-brand-900">
        ← Suhbatlar
      </Link>

      <div className="card mb-4 flex flex-wrap items-center justify-between gap-4 px-5 py-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="truncate text-lg font-bold tracking-tight text-slate-900">
              {conv.employee_name || conv.subject || "Suhbat"}
            </h1>
            {conv.branch_name && (
              <span className="inline-flex items-center rounded-md bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-800">
                {conv.branch_code ? `${conv.branch_code.replace(/^F-/i, "")}. ` : ""}
                {conv.branch_name}
              </span>
            )}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-slate-500">
            {conv.employee_phone && <span className="font-mono">{conv.employee_phone}</span>}
            <Badge tone={statusTone(conv.status)}>{conv.status}</Badge>
            <span>Boshlangan: {formatDateTime(conv.created_at)}</span>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div className="text-right text-sm">
            <div className="font-semibold text-slate-900">
              AI yordamchi: {conv.ai_enabled ? "yoqilgan" : "to'xtatilgan"}
            </div>
            <div className="text-xs text-slate-500">
              {conv.ai_enabled ? "Xodimlarga avtomatik javob beradi" : "Operator javob bermoqda"}
            </div>
          </div>
          <button
            onClick={toggleAi}
            disabled={toggling}
            className={conv.ai_enabled ? "btn-secondary" : "btn-primary"}
          >
            {toggling ? "…" : conv.ai_enabled ? "AI ni to'xtatish" : "AI ni davom ettirish"}
          </button>
        </div>
      </div>

      <div className="card flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="flex-1 space-y-4 overflow-y-auto bg-[#FAF8FE] px-5 py-5">
          {messages.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">Xabarlar yo&apos;q.</div>
          ) : (
            messages.map((m) => (
              <Bubble key={m.id} m={m} onPreview={(url, name) => setPreview({ url, name })} />
            ))
          )}
          <div ref={endRef} />
        </div>

        <form onSubmit={send} className="border-t border-purple-100 bg-white px-4 py-3">
          {actionError && (
            <div className="mb-2.5">
              <ErrorBox message={actionError} />
            </div>
          )}
          <div className="mb-2.5 flex flex-wrap gap-1.5">
            {QUICK_REPLIES.map((qr) => (
              <button
                key={qr}
                type="button"
                onClick={() => setText(qr)}
                className="rounded-full border border-purple-200/80 bg-[#FAF7FF] px-3 py-1 text-xs font-medium text-[#522178] transition hover:border-[#662D91] hover:bg-[#662D91] hover:text-white"
              >
                {qr}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2.5">
            <textarea
              rows={1}
              className="input h-11 resize-none py-2.5 leading-5"
              placeholder="Javob yozing… (Enter — yuborish)"
              value={text}
              maxLength={4000}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send(e);
                }
              }}
            />
            <button type="submit" disabled={sending || !text.trim()} className="btn-primary h-11 shrink-0 px-5">
              {sending ? "Yuborilmoqda…" : "Yuborish"}
            </button>
          </div>
          {conv.ai_enabled && (
            <p className="mt-1.5 text-xs text-slate-400">
              Eslatma: operator javob yuborganda AI avtomatik to&apos;xtatiladi.
            </p>
          )}
        </form>
      </div>

      {preview && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setPreview(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
        >
          <div className="relative max-h-[92vh] max-w-[92vw]" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setPreview(null)}
              className="absolute -right-3 -top-3 flex h-9 w-9 items-center justify-center rounded-full bg-white text-slate-900 shadow-lg transition hover:bg-purple-100"
              aria-label="Yopish"
            >
              ✕
            </button>
            <img
              src={preview.url}
              alt={preview.name}
              className="max-h-[88vh] max-w-[90vw] rounded-2xl object-contain shadow-2xl"
            />
          </div>
        </div>
      )}
    </div>
  );
}
