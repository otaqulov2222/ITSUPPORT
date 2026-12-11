"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { Spinner } from "./ui";

const nav = [
  { href: "/", label: "Boshqaruv paneli", icon: "M3 12l9-9 9 9M5 10v10h5v-6h4v6h5V10" },
  {
    href: "/conversations",
    label: "Suhbatlar",
    icon: "M21 12a8 8 0 01-11.6 7.1L3 21l1.9-5.4A8 8 0 1121 12z",
  },
  {
    href: "/tickets",
    label: "Murojaatlar",
    icon: "M4 7a2 2 0 012-2h12a2 2 0 012 2v3a2 2 0 000 4v3a2 2 0 01-2 2H6a2 2 0 01-2-2v-3a2 2 0 000-4V7z",
  },
  {
    href: "/ai-status",
    label: "AI va Bot",
    icon: "M12 2v3m-6 5h12a2 2 0 012 2v6a2 2 0 01-2 2H6a2 2 0 01-2-2v-6a2 2 0 012-2zm3 5h.01M15 15h.01",
  },
];

function Icon({ d }: { d: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-[18px] w-[18px] shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={d} />
    </svg>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  const { me, loading, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    if (!loading && !me) router.replace("/login");
  }, [loading, me, router]);

  useEffect(() => {
    try {
      if (localStorage.getItem("vm_sidebar_collapsed") === "1") {
        setCollapsed(true);
      }
    } catch {
      /* ignore */
    }
  }, []);

  function toggleSidebar() {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("vm_sidebar_collapsed", next ? "1" : "0");
      } catch {
        /* ignore */
      }
      return next;
    });
  }

  if (loading || !me) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F6F4FA]">
        <Spinner />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-[#F6F4FA]">
      {/* Chap yig'iladigan menyu */}
      <aside
        className={`sticky top-0 hidden h-screen shrink-0 flex-col bg-gradient-to-b from-[#1A092E] via-[#220C3D] to-[#130622] text-purple-100/80 shadow-xl transition-[width] duration-200 md:flex ${
          collapsed ? "w-[68px]" : "w-56"
        }`}
      >
        {/* Yuqori qism: ixcham brend + yig'ish tugmasi */}
        <div
          className={`flex h-14 items-center border-b border-white/10 ${
            collapsed ? "justify-center px-2" : "justify-between px-4"
          }`}
        >
          {!collapsed && (
            <Link href="/" className="flex items-center gap-2 truncate">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#FFCC00]" />
              <span className="truncate text-sm font-bold tracking-[0.14em] text-white">
                VAKSINAMED
              </span>
            </Link>
          )}
          <button
            type="button"
            onClick={toggleSidebar}
            title={collapsed ? "Menyuni ochish" : "Menyuni yig'ish"}
            aria-label={collapsed ? "Menyuni ochish" : "Menyuni yig'ish"}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/[0.06] text-purple-100 transition hover:border-[#FFCC00]/50 hover:bg-white/[0.12] hover:text-[#FFCC00]"
          >
            <svg
              viewBox="0 0 24 24"
              className={`h-4 w-4 transition-transform duration-200 ${collapsed ? "rotate-180" : ""}`}
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M15 18l-6-6 6-6" />
            </svg>
          </button>
        </div>

        {/* Navigatsiya */}
        <nav className="flex-1 space-y-1 px-2.5 py-4">
          {nav.map((item) => {
            const active =
              item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                title={collapsed ? item.label : undefined}
                className={`group flex items-center rounded-xl py-2.5 text-sm transition-all ${
                  collapsed ? "justify-center px-0" : "gap-3 px-3"
                } ${
                  active
                    ? "bg-white/[0.12] font-semibold text-white shadow-[inset_3px_0_0_#FFCC00]"
                    : "text-purple-200/70 hover:bg-white/[0.06] hover:text-white"
                }`}
              >
                <span className={active ? "text-[#FFCC00]" : "text-purple-300/65 group-hover:text-white"}>
                  <Icon d={item.icon} />
                </span>
                {!collapsed && <span className="truncate">{item.label}</span>}
              </Link>
            );
          })}
        </nav>

        {/* Faqat ixcham chiqish tugmasi */}
        <div className="border-t border-white/10 p-2.5">
          <button
            onClick={logout}
            title="Chiqish"
            className={`flex w-full items-center rounded-xl py-2.5 text-xs font-medium text-purple-200/80 transition hover:bg-red-500/15 hover:text-red-200 ${
              collapsed ? "justify-center px-0" : "gap-2.5 px-3"
            }`}
          >
            <svg
              viewBox="0 0 24 24"
              className="h-4 w-4 shrink-0"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9" />
            </svg>
            {!collapsed && <span>Chiqish</span>}
          </button>
        </div>
      </aside>

      {/* To'liq kenglikdagi asosiy qism (bo'sh chetlar yo'q) */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-purple-100 bg-white px-4 py-3 md:hidden">
          <span className="text-sm font-bold tracking-[0.12em] text-brand-800">VAKSINAMED</span>
          <div className="flex items-center gap-3 text-sm">
            {nav.map((n) => {
              const active = n.href === "/" ? pathname === "/" : pathname.startsWith(n.href);
              return (
                <Link
                  key={n.href}
                  href={n.href}
                  className={active ? "font-semibold text-brand-700" : "text-slate-600"}
                >
                  {n.label.split(" ")[0]}
                </Link>
              );
            })}
            <button onClick={logout} className="text-slate-500 hover:text-red-600">
              Chiqish
            </button>
          </div>
        </header>

        <main className="w-full flex-1 px-4 py-5 sm:px-6">{children}</main>
      </div>
    </div>
  );
}
