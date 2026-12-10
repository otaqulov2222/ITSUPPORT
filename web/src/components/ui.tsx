import type { ReactNode } from "react";

type Tone = "teal" | "purple" | "slate" | "amber" | "red" | "green" | "blue";

const tones: Record<Tone, string> = {
  teal: "bg-brand-50 text-brand-800 ring-brand-600/20",
  purple: "bg-brand-50 text-brand-800 ring-brand-600/20",
  slate: "bg-slate-100 text-slate-700 ring-slate-500/20",
  amber: "bg-amber-50 text-amber-800 ring-amber-600/25",
  red: "bg-red-50 text-red-700 ring-red-600/20",
  green: "bg-emerald-50 text-emerald-800 ring-emerald-600/20",
  blue: "bg-sky-50 text-sky-800 ring-sky-600/20",
};

export function Badge({ tone = "slate", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

export function statusTone(status: string): Tone {
  switch (status.toUpperCase()) {
    case "OPEN":
    case "NEW":
    case "REOPENED":
      return "blue";
    case "IN_PROGRESS":
    case "ASSIGNED":
    case "WAITING":
    case "WAITING_FOR_EMPLOYEE":
    case "AI_DIAGNOSING":
    case "AI_RESOLVING":
      return "amber";
    case "HUMAN_SUPPORT":
    case "ESCALATED":
      return "red";
    case "RESOLVED":
    case "CLOSED":
      return "green";
    default:
      return "slate";
  }
}

export function priorityTone(priority: string): Tone {
  switch (priority.toUpperCase()) {
    case "CRITICAL":
    case "URGENT":
      return "red";
    case "HIGH":
      return "amber";
    case "LOW":
      return "slate";
    default:
      return "purple";
  }
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions}
    </div>
  );
}

export function ErrorBox({ message }: { message: string }) {
  return (
    <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
      {message}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="px-5 py-14 text-center text-sm text-slate-500">{children}</div>;
}

export function Spinner() {
  return (
    <div className="flex items-center justify-center py-16">
      <div className="h-6 w-6 animate-spin rounded-full border-2 border-purple-200 border-t-brand-700" />
    </div>
  );
}
