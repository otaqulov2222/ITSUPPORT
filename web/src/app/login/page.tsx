"use client";

import { useEffect, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { ApiError } from "@/lib/api";

const INPUT =
  "block w-full rounded-xl border border-white/20 bg-white/[0.10] py-3.5 pl-11 pr-4 text-sm text-white " +
  "placeholder:text-purple-100/50 backdrop-blur-md transition focus:border-[#FFCC00]/80 focus:bg-white/[0.16] focus:outline-none focus:ring-4 focus:ring-[#FFCC00]/15";

function Svg({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className ?? "h-5 w-5"}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

const UserIcon = () => (
  <Svg className="h-[18px] w-[18px]">
    <circle cx="12" cy="8" r="4" />
    <path d="M4 21a8 8 0 0116 0" />
  </Svg>
);

const LockIcon = () => (
  <Svg className="h-[18px] w-[18px]">
    <rect x="5" y="11" width="14" height="10" rx="2.5" />
    <path d="M8 11V7.5a4 4 0 018 0V11" />
  </Svg>
);

const EyeIcon = () => (
  <Svg className="h-[18px] w-[18px]">
    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
    <circle cx="12" cy="12" r="3" />
  </Svg>
);

const EyeOffIcon = () => (
  <Svg className="h-[18px] w-[18px]">
    <path d="M3 3l18 18" />
    <path d="M10.6 5.1A10.4 10.4 0 0112 5c6.4 0 10 7 10 7a17.6 17.6 0 01-3.2 4.1M6.6 6.6C3.9 8.3 2 12 2 12s3.6 7 10 7c1.7 0 3.2-.5 4.5-1.2" />
    <path d="M9.9 9.9a3 3 0 004.2 4.2" />
  </Svg>
);

const WarnIcon = ({ className }: { className?: string }) => (
  <Svg className={className ?? "h-4 w-4"}>
    <path d="M12 3l10 18H2L12 3z" />
    <path d="M12 10v4M12 17.5v.5" />
  </Svg>
);

const ArrowIcon = ({ className }: { className?: string }) => (
  <Svg className={className ?? "h-4 w-4"}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </Svg>
);

export default function LoginPage() {
  const { me, loading, login } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [capsOn, setCapsOn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loading && me) router.replace("/");
  }, [loading, me, router]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      await login(email.trim(), password);
      router.replace("/");
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Kirishda xatolik yuz berdi. Qayta urinib ko'ring."
      );
    } finally {
      setBusy(false);
    }
  }

  function trackCaps(e: KeyboardEvent<HTMLInputElement>) {
    setCapsOn(e.getModifierState("CapsLock"));
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-gradient-to-br from-[#140726] via-[#220C3F] to-[#0D0419] p-4 sm:p-8">
      {/* Orqa fondagi jonli nur va shakllar — shisha orqali ko'rinib turishi uchun */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-[12%] top-[10%] h-[28rem] w-[28rem] rounded-full bg-[#8B3FD9]/45 blur-[95px] animate-float motion-reduce:animate-none"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-[8%] right-[14%] h-[26rem] w-[26rem] rounded-full bg-[#FFCC00]/30 blur-[100px] animate-float motion-reduce:animate-none [animation-delay:-4s]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-[42%] top-[52%] h-[22rem] w-[22rem] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#C084FC]/35 blur-[85px]"
      />
      {/* Shisha ortidagi silliq yorug'lik sharlari */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-[22%] top-[24%] h-44 w-44 rounded-full bg-gradient-to-br from-[#A855F7]/65 to-[#662D91]/20 blur-xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-[22%] left-[44%] h-36 w-36 rounded-full bg-gradient-to-tr from-[#FFCC00]/55 to-[#F59E0B]/15 blur-xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute right-[20%] top-[20%] h-48 w-48 rounded-full bg-gradient-to-bl from-[#7E22CE]/55 to-transparent blur-2xl"
      />

      {/* Yagona ikki qismli shisha karta */}
      <div className="relative z-10 grid w-full max-w-[920px] overflow-hidden rounded-[30px] border border-white/20 bg-white/[0.06] shadow-[0_32px_90px_-12px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.28)] backdrop-blur-2xl md:grid-cols-[46%_54%] animate-fade-up motion-reduce:animate-none">
        {/* Chap qism: sutrang shaffof shisha (frosted glass) + fonsiz VaksinaMed logo */}
        <section className="relative flex flex-col items-center justify-center overflow-hidden bg-white/[0.68] px-10 py-14 backdrop-blur-2xl">
          {/* Shishadagi diagonal yorug'lik jilosi */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-br from-white/50 via-white/10 to-[#662D91]/10"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -left-12 -top-12 h-48 w-48 rounded-full bg-[#662D91]/18 blur-2xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-12 -right-12 h-48 w-48 rounded-full bg-[#FFCC00]/28 blur-2xl"
          />

          <div className="relative z-10 flex flex-col items-center">
            <img
              src="/logo-vaksinamed.png"
              alt="VaksinaMed"
              className="h-auto w-60 object-contain drop-shadow-[0_8px_20px_rgba(102,45,145,0.18)] sm:w-64"
            />
            <div className="mt-7 flex items-center gap-3">
              <span className="h-[2px] w-8 rounded-full bg-[#662D91]/40" />
              <span className="text-xs font-bold uppercase tracking-[0.28em] text-[#522178]">
                IT Support
              </span>
              <span className="h-[2px] w-8 rounded-full bg-[#EAB308]" />
            </div>
          </div>
        </section>

        {/* O'ng qism: to'q shaffof shisha (dark frosted glass) kirish formasi */}
        <main className="relative flex flex-col justify-center border-t border-white/15 bg-gradient-to-br from-white/[0.12] via-white/[0.06] to-[#662D91]/[0.12] px-8 py-12 backdrop-blur-2xl sm:px-12 sm:py-16 md:border-l md:border-t-0">
          <div className="mx-auto w-full max-w-sm">
            <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
              Tizimga kirish
            </h1>

            <form onSubmit={onSubmit} className="mt-8 space-y-5">
              <div>
                <label htmlFor="login" className="mb-1.5 block text-sm font-medium text-purple-100/90">
                  Login
                </label>
                <div className="group relative">
                  <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-purple-200/70 transition group-focus-within:text-[#FFCC00]">
                    <UserIcon />
                  </span>
                  <input
                    id="login"
                    name="username"
                    type="text"
                    required
                    autoFocus
                    autoComplete="username"
                    className={INPUT}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Login"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-purple-100/90">
                  Parol
                </label>
                <div className="group relative">
                  <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-purple-200/70 transition group-focus-within:text-[#FFCC00]">
                    <LockIcon />
                  </span>
                  <input
                    id="password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    required
                    autoComplete="current-password"
                    className={`${INPUT} pr-12`}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onKeyDown={trackCaps}
                    onKeyUp={trackCaps}
                    onBlur={() => setCapsOn(false)}
                    placeholder="Parol"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Parolni yashirish" : "Parolni ko'rsatish"}
                    aria-pressed={showPassword}
                    tabIndex={-1}
                    className="absolute inset-y-0 right-0 flex items-center rounded-r-xl px-3.5 text-purple-200/70 transition hover:text-[#FFCC00] focus:outline-none focus-visible:text-[#FFCC00]"
                  >
                    {showPassword ? <EyeOffIcon /> : <EyeIcon />}
                  </button>
                </div>
                {capsOn && (
                  <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-[#FFCC00]">
                    <WarnIcon className="h-3.5 w-3.5" />
                    Caps Lock yoqilgan
                  </p>
                )}
              </div>

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-xl border border-red-400/35 bg-red-500/20 px-4 py-3 text-sm text-red-100 backdrop-blur-md"
                >
                  <WarnIcon className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="group relative mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#662D91] via-[#7E3AF2] to-[#5B21B6] px-4 py-3.5 text-sm font-semibold text-white shadow-[0_12px_30px_-6px_rgba(126,58,242,0.55)] ring-1 ring-white/20 transition hover:-translate-y-0.5 hover:shadow-[0_16px_36px_-6px_rgba(126,58,242,0.7)] hover:brightness-110 focus:outline-none focus-visible:ring-4 focus-visible:ring-[#FFCC00]/60 disabled:translate-y-0 disabled:cursor-not-allowed disabled:opacity-70"
              >
                {busy ? (
                  <>
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                    Kirilmoqda…
                  </>
                ) : (
                  <>
                    Kirish
                    <ArrowIcon className="h-4 w-4 text-[#FFCC00] transition group-hover:translate-x-1" />
                  </>
                )}
              </button>
            </form>
          </div>
        </main>
      </div>
    </div>
  );
}
