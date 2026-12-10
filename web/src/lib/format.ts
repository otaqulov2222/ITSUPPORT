export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${dd}.${mm}.${yyyy} ${hh}:${mi}`;
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function formatDayLabel(isoDate: string): string {
  // isoDate: YYYY-MM-DD (lokal sana)
  const [, m, d] = isoDate.split("-");
  return `${d}.${m}`;
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return "—";
  const diff = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(diff)) return "—";
  const m = Math.floor(diff / 60000);
  if (m < 1) return "hozirgina";
  if (m < 60) return `${m} daq. oldin`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} soat oldin`;
  return `${Math.floor(h / 24)} kun oldin`;
}

/** Davomiylik: daqiqa → "45 daq", "3 soat 20 daq", "2 kun 4 soat" */
export function formatDuration(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || Number.isNaN(minutes)) return "—";
  const total = Math.max(0, Math.round(minutes));
  if (total < 60) return `${total} daq`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h < 24) return m ? `${h} soat ${m} daq` : `${h} soat`;
  const d = Math.floor(h / 24);
  const rh = h % 24;
  return rh ? `${d} kun ${rh} soat` : `${d} kun`;
}

/** Ochiq murojaat qancha vaqtdan beri kutmoqda */
export function waitingMinutes(iso: string | null | undefined): number {
  if (!iso) return 0;
  return (Date.now() - new Date(iso).getTime()) / 60000;
}

export function shortId(id: string): string {
  return id.slice(0, 8);
}

const STATUS_UZ: Record<string, string> = {
  OPEN: "Ochiq",
  NEW: "Yangi",
  AI_DIAGNOSING: "AI tahlil qilmoqda",
  AI_RESOLVING: "AI hal qilmoqda",
  HUMAN_SUPPORT: "Operator kutilmoqda",
  WAITING_FOR_EMPLOYEE: "Xodim javobi kutilmoqda",
  WAITING: "Kutilmoqda",
  IN_PROGRESS: "Jarayonda",
  ASSIGNED: "Tayinlangan",
  ESCALATED: "Eskalatsiya",
  REOPENED: "Qayta ochildi",
  RESOLVED: "Hal qilindi",
  CLOSED: "Yopildi",
  CANCELLED: "Bekor qilindi",
};

const PRIORITY_UZ: Record<string, string> = {
  LOW: "Past",
  MEDIUM: "O'rtacha",
  HIGH: "Yuqori",
  CRITICAL: "Shoshilinch",
  URGENT: "Shoshilinch",
};

const CATEGORY_UZ: Record<string, string> = {
  OTHER: "Boshqa",
  POS: "F-Kassa",
  PRINTING: "Printer / chek",
  PRINTER: "Printer / chek",
  NETWORK: "Tarmoq / Wi-Fi",
  SOFTWARE: "Dastur / FOM",
  FOM: "FOM",
  FISCAL: "Fiskal modul",
  HARDWARE: "Kompyuter",
  SCANNER: "Skaner",
  INVENTORY: "Ombor",
  SALES: "Sotuv / narx",
  PAYMENT: "To'lov",
  ACCESS: "Kirish / parol",
};

/** Operator murojaat holatini o'zgartirganda tanlanadigan variantlar */
export const TICKET_STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: "HUMAN_SUPPORT", label: "Operator kutilmoqda" },
  { value: "IN_PROGRESS", label: "Jarayonda" },
  { value: "WAITING_FOR_EMPLOYEE", label: "Xodim javobi kutilmoqda" },
  { value: "RESOLVED", label: "Hal qilindi" },
  { value: "CLOSED", label: "Yopildi" },
  { value: "REOPENED", label: "Qayta ochildi" },
];

export const TICKET_PRIORITY_OPTIONS: { value: string; label: string }[] = [
  { value: "CRITICAL", label: "Shoshilinch" },
  { value: "HIGH", label: "Yuqori" },
  { value: "MEDIUM", label: "O'rtacha" },
  { value: "LOW", label: "Past" },
];

export const TICKET_CLOSED_STATUSES = ["RESOLVED", "CLOSED", "CANCELLED"];

export function isTicketClosed(status: string): boolean {
  return TICKET_CLOSED_STATUSES.includes(status.toUpperCase());
}

export function statusLabelUz(status: string): string {
  return STATUS_UZ[status.toUpperCase()] ?? status;
}

export function priorityLabelUz(priority: string): string {
  return PRIORITY_UZ[priority.toUpperCase()] ?? priority;
}

export function categoryLabelUz(category: string): string {
  return CATEGORY_UZ[category.toUpperCase()] ?? category;
}

export function priorityRank(priority: string): number {
  switch (priority.toUpperCase()) {
    case "CRITICAL":
    case "URGENT":
      return 0;
    case "HIGH":
      return 1;
    case "MEDIUM":
      return 2;
    default:
      return 3;
  }
}

export function branchLabel(branchCode?: string | null, branchName?: string | null): string {
  if (branchName && branchCode) {
    const num = branchCode.replace(/^F-/i, "");
    return `${num}. ${branchName}`;
  }
  return branchName || branchCode || "—";
}
