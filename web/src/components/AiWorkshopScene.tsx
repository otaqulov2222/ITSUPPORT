"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { AiActivityEvent, AiProviderStatus } from "@/lib/types";

export type DemoFlow = "auto" | "text" | "vision";

interface Props {
  botStatus: "active" | "degraded" | "idle";
  playbookRulesCount: number;
  totalRequestsToday: number;
  lastActivityAt: string | null;
  providers: AiProviderStatus[];
  recentActivity?: AiActivityEvent[];
  selectedId: string | null;
  flowMode: DemoFlow;
  onFlowModeChange: (mode: DemoFlow) => void;
  onSelectProvider: (id: string) => void;
}

interface Pt {
  x: number;
  y: number;
}

interface HitBox {
  id: string;
  x: number;
  y: number;
  r: number;
}

type RobotPhase =
  | "sitting_idle"
  | "standing_up"
  | "walking_to_dispatch"
  | "returning_to_desk"
  | "working_at_desk"
  | "delivering_reply"
  | "walking_to_chair"
  | "sitting_down";

interface RobotState {
  id: string;
  u: number;
  v: number;
  chairU: number;
  chairV: number;
  deskU: number;
  deskV: number;
  facing: number; // -1 = chap-yuqori (stol tomon), 1 = o'ng-past
  sitFactor: number; // 1 = kresloda o'tiribdi, 0 = tik
  walkPhase: number;
  phase: RobotPhase;
  phaseTimer: number;
  carrying: string | null;
  carryingLabel: string;
  taskLabel: string;
}

interface ActiveSignal {
  fromU: number;
  fromV: number;
  toU: number;
  toV: number;
  progress: number;
  color: string;
  label: string;
}

const LOGICAL_W = 1200;
const LOGICAL_H = 560;
const ORIGIN_X = 535;
const ORIGIN_Y = 112;
const TILE_W = 46;
const TILE_H = 20.5;

const ACCENT: Record<string, { main: string; dark: string; title: string }> = {
  gemini: { main: "#0284C7", dark: "#0369A1", title: "Gemini AI" },
  groq: { main: "#EA580C", dark: "#C2410C", title: "Groq AI" },
  cloudflare: { main: "#D97706", dark: "#B45309", title: "Cloudflare AI" },
  sambanova: { main: "#7E22CE", dark: "#6B21A8", title: "SambaNova AI" },
};

function fmtNum(n: number): string {
  return new Intl.NumberFormat("uz-UZ").format(Math.round(n));
}

function fmtShortTime(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleTimeString("uz-UZ", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return iso;
  }
}

function iso(u: number, v: number, z = 0): Pt {
  return {
    x: ORIGIN_X + (u - v) * TILE_W,
    y: ORIGIN_Y + (u + v) * TILE_H - z,
  };
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** Tiniq 3D izometrik prizma */
function drawIsoBox(
  ctx: CanvasRenderingContext2D,
  u: number,
  v: number,
  du: number,
  dv: number,
  z0: number,
  h: number,
  topFill: string | CanvasGradient,
  leftFill: string | CanvasGradient,
  rightFill: string | CanvasGradient,
  stroke?: string,
) {
  const p00t = iso(u, v, z0 + h);
  const p10t = iso(u + du, v, z0 + h);
  const p11t = iso(u + du, v + dv, z0 + h);
  const p01t = iso(u, v + dv, z0 + h);

  const p10b = iso(u + du, v, z0);
  const p11b = iso(u + du, v + dv, z0);
  const p01b = iso(u, v + dv, z0);

  // Chap-old yuz
  ctx.beginPath();
  ctx.moveTo(p01t.x, p01t.y);
  ctx.lineTo(p11t.x, p11t.y);
  ctx.lineTo(p11b.x, p11b.y);
  ctx.lineTo(p01b.x, p01b.y);
  ctx.closePath();
  ctx.fillStyle = leftFill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // O'ng-old yuz
  ctx.beginPath();
  ctx.moveTo(p10t.x, p10t.y);
  ctx.lineTo(p11t.x, p11t.y);
  ctx.lineTo(p11b.x, p11b.y);
  ctx.lineTo(p10b.x, p10b.y);
  ctx.closePath();
  ctx.fillStyle = rightFill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }

  // Ustki yuz
  ctx.beginPath();
  ctx.moveTo(p00t.x, p00t.y);
  ctx.lineTo(p10t.x, p10t.y);
  ctx.lineTo(p11t.x, p11t.y);
  ctx.lineTo(p01t.x, p01t.y);
  ctx.closePath();
  ctx.fillStyle = topFill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

/** Yorug', tiniq va zamonaviy VaksinaMed IT Ofisi arxitekturasi */
function drawOfficeArchitecture(
  ctx: CanvasRenderingContext2D,
  totalReqs: number,
  rulesCount: number,
  hasActiveJob: boolean,
) {
  const U = 12;
  const V = 8.6;
  const WALL_H = 112;

  // Pol platformasi — issiq yorug' ofis toshi/yog'och + aniq qalin kesim
  drawIsoBox(
    ctx,
    0,
    0,
    U,
    V,
    -20,
    20,
    "#EEF1F7",
    "#CBD5E1",
    "#94A3B8",
    "#64748B",
  );

  // Pol plitka chiziqlari (tiniq arxitektura panjarasi)
  ctx.lineWidth = 1;
  for (let i = 1; i < U; i++) {
    const a = iso(i, 0, 0);
    const b = iso(i, V, 0);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.strokeStyle = i % 2 === 0 ? "rgba(100, 116, 139, 0.20)" : "rgba(100, 116, 139, 0.09)";
    ctx.stroke();
  }
  for (let j = 1; j < Math.ceil(V); j++) {
    const a = iso(0, j, 0);
    const b = iso(U, j, 0);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.strokeStyle = j % 2 === 0 ? "rgba(100, 116, 139, 0.20)" : "rgba(100, 116, 139, 0.09)";
    ctx.stroke();
  }

  // 4 ta ishchi zona gilamchasi (simmetrik 2x2)
  const zones: { u: number; v: number; du: number; dv: number; tint: string }[] = [
    { u: 2.1, v: 1.15, du: 2.8, dv: 2.35, tint: "rgba(14, 165, 233, 0.09)" },  // Gemini
    { u: 6.7, v: 1.15, du: 2.8, dv: 2.35, tint: "rgba(234, 88, 12, 0.09)" },   // Groq
    { u: 2.1, v: 5.65, du: 2.8, dv: 2.35, tint: "rgba(217, 119, 6, 0.09)" },   // Cloudflare
    { u: 6.7, v: 5.65, du: 2.8, dv: 2.35, tint: "rgba(126, 34, 206, 0.08)" },  // SambaNova
  ];
  for (const z of zones) {
    const p0 = iso(z.u, z.v, 0.5);
    const p1 = iso(z.u + z.du, z.v, 0.5);
    const p2 = iso(z.u + z.du, z.v + z.dv, 0.5);
    const p3 = iso(z.u, z.v + z.dv, 0.5);
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.lineTo(p3.x, p3.y);
    ctx.closePath();
    ctx.fillStyle = z.tint;
    ctx.fill();
    ctx.strokeStyle = "rgba(100, 116, 139, 0.22)";
    ctx.stroke();
  }

  // Markaziy yurish yo'lagi (kovrolin yo'lak)
  const pathPts = [iso(0.8, 3.85, 0.4), iso(11.2, 3.85, 0.4), iso(11.2, 4.95, 0.4), iso(0.8, 4.95, 0.4)];
  ctx.beginPath();
  pathPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
  ctx.fillStyle = "rgba(102, 45, 145, 0.08)";
  ctx.fill();

  // Chap-orqa devor (yorug' me'moriy devor)
  const wL0 = iso(0, 0, 0);
  const wL1 = iso(0, V, 0);
  const wL1t = iso(0, V, WALL_H);
  const wL0t = iso(0, 0, WALL_H);
  const wallLeftGrad = ctx.createLinearGradient(wL1.x, wL0t.y, wL0.x, wL0.y);
  wallLeftGrad.addColorStop(0, "#FFFFFF");
  wallLeftGrad.addColorStop(1, "#E2E8F0");
  ctx.beginPath();
  ctx.moveTo(wL0.x, wL0.y);
  ctx.lineTo(wL1.x, wL1.y);
  ctx.lineTo(wL1t.x, wL1t.y);
  ctx.lineTo(wL0t.x, wL0t.y);
  ctx.closePath();
  ctx.fillStyle = wallLeftGrad;
  ctx.fill();
  ctx.strokeStyle = "#94A3B8";
  ctx.stroke();

  // O'ng-orqa devor (engil kontrast soya)
  const wR1 = iso(U, 0, 0);
  const wR1t = iso(U, 0, WALL_H);
  const wallRightGrad = ctx.createLinearGradient(wL0.x, wL0t.y, wR1.x, wR1.y);
  wallRightGrad.addColorStop(0, "#E2E8F0");
  wallRightGrad.addColorStop(1, "#CBD5E1");
  ctx.beginPath();
  ctx.moveTo(wL0.x, wL0.y);
  ctx.lineTo(wR1.x, wR1.y);
  ctx.lineTo(wR1t.x, wR1t.y);
  ctx.lineTo(wL0t.x, wL0t.y);
  ctx.closePath();
  ctx.fillStyle = wallRightGrad;
  ctx.fill();
  ctx.strokeStyle = "#94A3B8";
  ctx.stroke();

  // VaksinaMed binafsha dekorativ devor tasmasi (plintus + ustki bezak)
  const strip0 = iso(0, 0, 6);
  const stripL = iso(0, V, 6);
  const stripR = iso(U, 0, 6);
  ctx.strokeStyle = "#662D91";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(stripL.x, stripL.y);
  ctx.lineTo(strip0.x, strip0.y);
  ctx.lineTo(stripR.x, stripR.y);
  ctx.stroke();
  ctx.lineWidth = 1;

  // Chap devorda Yorug' Panoramali Ofis Oynasi (kun yorug'ligi bilan)
  const win0 = iso(0, 1.8, 24);
  const win1 = iso(0, 6.2, 24);
  const win1t = iso(0, 6.2, 92);
  const win0t = iso(0, 1.8, 92);
  const winGrad = ctx.createLinearGradient(win1.x, win0t.y, win0.x, win0.y);
  winGrad.addColorStop(0, "#BAE6FD");
  winGrad.addColorStop(0.55, "#E0F2FE");
  winGrad.addColorStop(1, "#7DD3FC");
  ctx.beginPath();
  ctx.moveTo(win0.x, win0.y);
  ctx.lineTo(win1.x, win1.y);
  ctx.lineTo(win1t.x, win1t.y);
  ctx.lineTo(win0t.x, win0t.y);
  ctx.closePath();
  ctx.fillStyle = winGrad;
  ctx.fill();
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // Deraza romlari
  for (const mv of [3.26, 4.73]) {
    const mb = iso(0, mv, 24);
    const mt = iso(0, mv, 92);
    ctx.beginPath();
    ctx.moveTo(mb.x, mb.y);
    ctx.lineTo(mt.x, mt.y);
    ctx.stroke();
  }
  ctx.lineWidth = 1;

  // Oynadan polga tushayotgan yumshoq quyosh nuri
  const sun0 = iso(0, 1.8, 0.5);
  const sun1 = iso(0, 6.2, 0.5);
  const sun2 = iso(2.4, 6.2, 0.5);
  const sun3 = iso(2.4, 1.8, 0.5);
  const sunGrad = ctx.createLinearGradient(sun0.x, sun0.y, sun2.x, sun2.y);
  sunGrad.addColorStop(0, "rgba(255, 255, 255, 0.35)");
  sunGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
  ctx.beginPath();
  ctx.moveTo(sun0.x, sun0.y);
  ctx.lineTo(sun1.x, sun1.y);
  ctx.lineTo(sun2.x, sun2.y);
  ctx.lineTo(sun3.x, sun3.y);
  ctx.closePath();
  ctx.fillStyle = sunGrad;
  ctx.fill();

  // O'ng devordagi Katta LED Monitoring Paneli (tiniq to'q displey)
  const m0 = iso(4.4, 0, 28);
  const m1 = iso(8.6, 0, 28);
  const m1t = iso(8.6, 0, 90);
  const m0t = iso(4.4, 0, 90);
  ctx.beginPath();
  ctx.moveTo(m0.x, m0.y);
  ctx.lineTo(m1.x, m1.y);
  ctx.lineTo(m1t.x, m1t.y);
  ctx.lineTo(m0t.x, m0t.y);
  ctx.closePath();
  ctx.fillStyle = "#0F172A";
  ctx.fill();
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.lineWidth = 1;

  // Monitor ichidagi yozuvlar
  const mMid = iso(6.5, 0, 70);
  ctx.save();
  ctx.translate(mMid.x, mMid.y);
  ctx.rotate(Math.atan2(TILE_H, TILE_W));
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "800 11px ui-sans-serif, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("VAKSINAMED IT SUPPORT", 0, -5);
  ctx.fillStyle = hasActiveJob ? "#34D399" : "#38BDF8";
  ctx.font = "700 9.5px ui-monospace, monospace";
  ctx.fillText(
    hasActiveJob ? "● SO'ROV QAYTA ISHLANMOQDA" : "● TIZIM TAYYOR (KUTISHDA)",
    0,
    12,
  );
  ctx.fillStyle = "#CBD5E1";
  ctx.fillText(`BUGUN: ${fmtNum(totalReqs)} SO'ROV  |  KATALOG: ${rulesCount}`, 0, 28);
  ctx.restore();
}

/** Haqiqiy 19" Server Shkafi */
function drawServerRack(ctx: CanvasRenderingContext2D, u: number, v: number, t: number, busy: boolean) {
  drawIsoBox(
    ctx,
    u,
    v,
    0.8,
    0.65,
    0,
    84,
    "#475569",
    "#334155",
    "#1E293B",
    "#0F172A",
  );
  for (let row = 0; row < 7; row++) {
    const z = 10 + row * 9.8;
    const l = iso(u + 0.1, v + 0.66, z);
    const r = iso(u + 0.68, v + 0.66, z);
    ctx.strokeStyle = "#0F172A";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(l.x, l.y);
    ctx.lineTo(r.x, r.y);
    ctx.stroke();

    const led = iso(u + 0.16, v + 0.66, z);
    const on = busy ? Math.sin(t * 10 + row * 2) > -0.2 : row % 2 === 0;
    ctx.fillStyle = on ? "#10B981" : "#475569";
    ctx.beginPath();
    ctx.arc(led.x, led.y, 1.7, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.lineWidth = 1;
}

/** Ofis gultuvagi */
function drawOfficePlant(ctx: CanvasRenderingContext2D, u: number, v: number) {
  drawIsoBox(ctx, u, v, 0.5, 0.5, 0, 18, "#F8FAFC", "#CBD5E1", "#94A3B8", "#64748B");
  const c = iso(u + 0.25, v + 0.25, 25);
  const clusters = [
    { dx: -7, dy: -2, r: 7, col: "#15803D" },
    { dx: 7, dy: -1, r: 6.5, col: "#16A34A" },
    { dx: -2, dy: -9, r: 7.5, col: "#22C55E" },
    { dx: 4, dy: -7, r: 6, col: "#4ADE80" },
    { dx: 0, dy: 1, r: 5.5, col: "#166534" },
  ];
  for (const lf of clusters) {
    ctx.fillStyle = lf.col;
    ctx.beginPath();
    ctx.arc(c.x + lf.dx, c.y + lf.dy, lf.r, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Ergonomik ofis kreslosi */
function drawOfficeChair(ctx: CanvasRenderingContext2D, u: number, v: number) {
  const base = iso(u, v, 0);
  // Soya
  ctx.fillStyle = "rgba(15, 23, 42, 0.18)";
  ctx.beginPath();
  ctx.ellipse(base.x, base.y + 2, 16, 7, 0, 0, Math.PI * 2);
  ctx.fill();

  // 5-nuqtali g'ildirakli oyoq
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(base.x - 12, base.y + 3);
  ctx.lineTo(base.x + 12, base.y - 3);
  ctx.moveTo(base.x - 11, base.y - 4);
  ctx.lineTo(base.x + 11, base.y + 4);
  ctx.stroke();

  // Ustun
  ctx.strokeStyle = "#1E293B";
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(base.x, base.y);
  ctx.lineTo(base.x, base.y - 14);
  ctx.stroke();
  ctx.lineWidth = 1;

  // O'rindiq
  drawIsoBox(ctx, u - 0.3, v - 0.3, 0.6, 0.6, 13, 5, "#334155", "#1E293B", "#0F172A", "#0F172A");

  // Suyanchiq (kresloning orqa tomoni)
  drawIsoBox(ctx, u - 0.28, v + 0.22, 0.56, 0.12, 18, 22, "#475569", "#334155", "#1E293B", "#0F172A");
}

/** Tiniq stol va kreslo yorlig'i (oq/to'q kartochka polda) */
function drawStationTag(
  ctx: CanvasRenderingContext2D,
  u: number,
  v: number,
  title: string,
  subtitle: string,
  accent: string,
  selected: boolean,
  isSleep: boolean,
) {
  const p = iso(u, v, 0);
  ctx.font = "700 10px ui-sans-serif, system-ui, sans-serif";
  const w1 = ctx.measureText(title).width;
  ctx.font = "600 8.5px ui-sans-serif, system-ui, sans-serif";
  const w2 = ctx.measureText(subtitle).width;
  const bw = Math.max(w1, w2) + 20;

  ctx.fillStyle = selected ? "#1E1B4B" : "rgba(255, 255, 255, 0.94)";
  ctx.strokeStyle = selected ? "#FFCC00" : isSleep ? "#94A3B8" : accent;
  ctx.lineWidth = selected ? 2 : 1.2;
  drawRoundedRect(ctx, p.x - bw / 2, p.y, bw, 31, 7);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = selected ? "#FFFFFF" : "#0F172A";
  ctx.font = "700 10px ui-sans-serif, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(title, p.x, p.y + 13);

  ctx.fillStyle = selected ? "#FDE047" : isSleep ? "#64748B" : accent;
  ctx.font = "600 8.5px ui-sans-serif, system-ui, sans-serif";
  ctx.fillText(subtitle, p.x, p.y + 25);
  ctx.lineWidth = 1;
}

/** Zamonaviy yorug'-yong'oq / metall ish stoli + qo'sh monitor */
function drawOfficeDesk(
  ctx: CanvasRenderingContext2D,
  u: number,
  v: number,
  du: number,
  dv: number,
  accent: string,
  screenActive: boolean,
  isVision: boolean,
  isSleep: boolean,
  selected: boolean,
  t: number,
) {
  // Stol soyasi
  const sh0 = iso(u, v, 0);
  const sh1 = iso(u + du, v, 0);
  const sh2 = iso(u + du, v + dv, 0);
  const sh3 = iso(u, v + dv, 0);
  ctx.fillStyle = "rgba(15, 23, 42, 0.16)";
  ctx.beginPath();
  ctx.moveTo(sh0.x + 4, sh0.y + 5);
  ctx.lineTo(sh1.x + 4, sh1.y + 5);
  ctx.lineTo(sh2.x + 4, sh2.y + 5);
  ctx.lineTo(sh3.x + 4, sh3.y + 5);
  ctx.closePath();
  ctx.fill();

  // Stol oyoqlari
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 2.6;
  for (const [cu, cv] of [
    [u + 0.08, v + 0.08],
    [u + du - 0.14, v + 0.08],
    [u + du - 0.14, v + dv - 0.14],
    [u + 0.08, v + dv - 0.14],
  ]) {
    const b = iso(cu, cv, 0);
    const tp = iso(cu, cv, 22);
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(tp.x, tp.y);
    ctx.stroke();
  }
  ctx.lineWidth = 1;

  // Stol taxtasi (iliq yong'oq / eman daraxti rangi, qora stendda tiniq ko'rinadi)
  drawIsoBox(
    ctx,
    u,
    v,
    du,
    dv,
    21,
    3.5,
    selected ? "#FDE68A" : "#D6B892",
    "#B59268",
    "#8E6E49",
    selected ? accent : "#64748B",
  );

  // Klaviatura + sichqoncha
  drawIsoBox(ctx, u + 0.25, v + dv - 0.34, 0.58, 0.2, 24.5, 1.3, "#1E293B", "#0F172A", "#020617");
  drawIsoBox(ctx, u + 0.92, v + dv - 0.32, 0.14, 0.16, 24.5, 1.3, "#334155", "#0F172A", "#020617");

  // Qo'sh monitor
  const mon1 = iso(u + 0.48, v + 0.24, 25);
  const mon2 = iso(u + 1.08, v + 0.24, 25);

  for (const mp of [mon1, mon2]) {
    ctx.fillStyle = "#334155";
    ctx.fillRect(mp.x - 2, mp.y - 6, 4, 7);
    ctx.fillStyle = isSleep ? "#1E293B" : screenActive ? "#09152B" : "#0F172A";
    ctx.strokeStyle = screenActive ? accent : "#334155";
    ctx.lineWidth = screenActive ? 1.8 : 1.2;
    drawRoundedRect(ctx, mp.x - 17, mp.y - 26, 34, 21, 2.5);
    ctx.fill();
    ctx.stroke();

    if (screenActive) {
      if (isVision) {
        ctx.fillStyle = "rgba(56, 189, 248, 0.45)";
        ctx.fillRect(mp.x - 13, mp.y - 22, 15, 11);
        ctx.fillStyle = "#7DD3FC";
        ctx.fillRect(mp.x + 4, mp.y - 22, 9, 2.5);
        ctx.fillRect(mp.x + 4, mp.y - 17, 7, 2.5);
        const sy = mp.y - 23 + ((Math.sin(t * 6) + 1) / 2) * 15;
        ctx.strokeStyle = "#38BDF8";
        ctx.beginPath();
        ctx.moveTo(mp.x - 14, sy);
        ctx.lineTo(mp.x + 14, sy);
        ctx.stroke();
      } else {
        ctx.fillStyle = accent;
        ctx.fillRect(mp.x - 13, mp.y - 22, 20, 2.5);
        ctx.fillStyle = "#E2E8F0";
        ctx.fillRect(mp.x - 13, mp.y - 16, 24, 2);
        ctx.fillRect(mp.x - 13, mp.y - 11, 16, 2);
      }
    } else if (!isSleep) {
      ctx.fillStyle = "rgba(148, 163, 184, 0.45)";
      ctx.fillRect(mp.x - 9, mp.y - 16, 18, 2);
    }
  }
  ctx.lineWidth = 1;
}

/** Markaziy Marshrutlash Stoli */
function drawDispatchDesk(ctx: CanvasRenderingContext2D, active: boolean, rulesCount: number) {
  const u = 5.1;
  const v = 3.85;

  // Soya
  const s0 = iso(u, v, 0);
  const s2 = iso(u + 1.35, v + 1.0, 0);
  ctx.fillStyle = "rgba(15, 23, 42, 0.16)";
  ctx.beginPath();
  ctx.ellipse((s0.x + s2.x) / 2, (s0.y + s2.y) / 2 + 4, 48, 22, 0, 0, Math.PI * 2);
  ctx.fill();

  for (const [cu, cv] of [
    [u + 0.1, v + 0.1],
    [u + 1.25, v + 0.1],
    [u + 1.25, v + 0.9],
    [u + 0.1, v + 0.9],
  ]) {
    const b = iso(cu, cv, 0);
    const tp = iso(cu, cv, 20);
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(tp.x, tp.y);
    ctx.stroke();
  }
  ctx.lineWidth = 1;

  drawIsoBox(
    ctx,
    u,
    v,
    1.35,
    1.0,
    19,
    3.5,
    "#FFFFFF",
    "#E2E8F0",
    "#CBD5E1",
    active ? "#662D91" : "#64748B",
  );

  // Ustidagi marshrutizator bloki
  drawIsoBox(
    ctx,
    u + 0.38,
    v + 0.3,
    0.58,
    0.4,
    22.5,
    8.5,
    "#334155",
    "#1E293B",
    "#0F172A",
    active ? "#10B981" : "#475569",
  );
  const led = iso(u + 0.52, v + 0.71, 27);
  ctx.fillStyle = active ? "#10B981" : "#38BDF8";
  ctx.beginPath();
  ctx.arc(led.x, led.y, 2.2, 0, Math.PI * 2);
  ctx.fill();
}

/** Telegram Kirish / Chiqish Terminal Stoli */
function drawGatewayTerminal(
  ctx: CanvasRenderingContext2D,
  u: number,
  v: number,
  color: string,
  title: string,
  subtitle: string,
  active: boolean,
  icon: "telegram" | "reply",
) {
  drawIsoBox(
    ctx,
    u - 0.38,
    v - 0.38,
    0.76,
    0.76,
    0,
    22,
    "#FFFFFF",
    "#CBD5E1",
    "#94A3B8",
    active ? color : "#64748B",
  );

  const scr = iso(u, v, 38);
  ctx.fillStyle = "#334155";
  ctx.fillRect(scr.x - 2, scr.y + 8, 4, 8);

  ctx.fillStyle = active ? "#082F49" : "#0F172A";
  ctx.strokeStyle = active ? color : "#334155";
  ctx.lineWidth = 1.6;
  drawRoundedRect(ctx, scr.x - 18, scr.y - 14, 36, 24, 4);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  if (icon === "telegram") {
    ctx.beginPath();
    ctx.moveTo(scr.x - 8, scr.y - 2);
    ctx.lineTo(scr.x + 8, scr.y - 8);
    ctx.lineTo(scr.x + 4, scr.y + 5);
    ctx.lineTo(scr.x - 1, scr.y + 1);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(scr.x - 7, scr.y - 1);
    ctx.lineTo(scr.x - 1, scr.y + 4);
    ctx.lineTo(scr.x + 8, scr.y - 6);
    ctx.stroke();
  }
  ctx.lineWidth = 1;

  drawStationTag(ctx, u, v + 0.88, title, subtitle, color, active, false);
}

/** Keramik-oq va titan rangli, aniq konturli gumanoid ofis roboti */
function drawHumanoidRobot(
  ctx: CanvasRenderingContext2D,
  r: RobotState,
  provider: AiProviderStatus | undefined,
  t: number,
  selected: boolean,
  hovered: boolean,
): Pt {
  const meta = ACCENT[r.id] || ACCENT.gemini;
  const status = provider?.status ?? "active";
  const isSleep = status === "standby";
  const isBusy =
    r.phase !== "sitting_idle" &&
    r.phase !== "sitting_down" &&
    r.phase !== "standing_up";
  const isWalking =
    r.phase === "walking_to_dispatch" ||
    r.phase === "returning_to_desk" ||
    r.phase === "delivering_reply" ||
    r.phase === "walking_to_chair";

  const pos = iso(r.u, r.v, 2);
  const sit = r.sitFactor;
  const hipDrop = sit * 11;
  const walkBob = isWalking ? Math.abs(Math.sin(r.walkPhase * 2)) * 2.5 : 0;
  const breath = Math.sin(t * 2.0 + r.chairU) * 0.6;

  ctx.save();
  ctx.translate(pos.x, pos.y);

  // Pol soyasi
  ctx.fillStyle = `rgba(15, 23, 42, ${lerp(0.28, 0.14, sit)})`;
  ctx.beginPath();
  ctx.ellipse(0, 2, lerp(16, 12, sit), lerp(6.5, 4.5, sit), 0, 0, Math.PI * 2);
  ctx.fill();

  if (selected || hovered) {
    ctx.strokeStyle = selected ? "#662D91" : meta.main;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(0, 2, 23, 9.5, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // OYOQLAR
  const strideL = isWalking ? Math.sin(r.walkPhase * 2) * 5.5 : 0;
  const strideR = isWalking ? -Math.sin(r.walkPhase * 2) * 5.5 : 0;
  const liftL = isWalking ? Math.max(0, Math.cos(r.walkPhase * 2)) * 3.5 : 0;
  const liftR = isWalking ? Math.max(0, -Math.cos(r.walkPhase * 2)) * 3.5 : 0;
  const kneeFwd = sit * r.facing * 7.5;

  const drawLeg = (side: -1 | 1, stride: number, lift: number) => {
    const hipX = side * 5.2;
    const hipY = -20 + hipDrop - walkBob;
    const kneeX = hipX + kneeFwd + stride * 0.45;
    const kneeY = hipY + lerp(10, 4, sit) - lift * 0.5;
    const footX = hipX + kneeFwd * 1.15 + stride;
    const footY = -1 - lift;

    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 5.8;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(hipX, hipY);
    ctx.lineTo(kneeX, kneeY);
    ctx.stroke();

    ctx.fillStyle = "#0F172A";
    ctx.beginPath();
    ctx.arc(kneeX, kneeY, 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "#E2E8F0";
    ctx.lineWidth = 5.2;
    ctx.beginPath();
    ctx.moveTo(kneeX, kneeY);
    ctx.lineTo(footX, footY - 2);
    ctx.stroke();

    ctx.fillStyle = "#1E293B";
    ctx.strokeStyle = isSleep ? "#64748B" : meta.main;
    ctx.lineWidth = 1.2;
    drawRoundedRect(ctx, footX - 4.5, footY - 3, 9, 4.5, 2);
    ctx.fill();
    ctx.stroke();
  };

  drawLeg(-1, strideL, liftL);
  drawLeg(1, strideR, liftR);

  // TANA
  const torsoY = -20 + hipDrop - walkBob + breath;
  const lean = isWalking ? r.facing * 0.06 : r.phase === "working_at_desk" ? r.facing * 0.05 : 0;

  ctx.save();
  ctx.translate(0, torsoY);
  ctx.rotate(lean);

  ctx.fillStyle = "#1E293B";
  drawRoundedRect(ctx, -7, -6, 14, 8, 3);
  ctx.fill();

  const chestGrad = ctx.createLinearGradient(-13, -26, 13, -3);
  chestGrad.addColorStop(0, "#FFFFFF");
  chestGrad.addColorStop(0.55, "#E2E8F0");
  chestGrad.addColorStop(1, "#94A3B8");

  ctx.beginPath();
  ctx.moveTo(-12.5, -24);
  ctx.lineTo(12.5, -24);
  ctx.lineTo(9.5, -4);
  ctx.lineTo(-9.5, -4);
  ctx.closePath();
  ctx.fillStyle = chestGrad;
  ctx.fill();
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Ko'krak emblema paneli
  ctx.fillStyle = "#0F172A";
  drawRoundedRect(ctx, -6.5, -21, 13, 10, 3);
  ctx.fill();
  const statusLed =
    status === "active"
      ? isBusy
        ? "#10B981"
        : meta.main
      : status === "rate_limited"
        ? "#F59E0B"
        : status === "error"
          ? "#F43F5E"
          : "#64748B";
  ctx.fillStyle = statusLed;
  ctx.beginPath();
  ctx.arc(0, -16, 2.7, 0, Math.PI * 2);
  ctx.fill();

  // Yelka tasmasi
  ctx.strokeStyle = isSleep ? "#64748B" : meta.main;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(-11, -24);
  ctx.lineTo(11, -24);
  ctx.stroke();
  ctx.lineWidth = 1;

  // QO'LLAR
  const drawArm = (side: -1 | 1) => {
    const shX = side * 13;
    const shY = -22;
    let elbowX = shX + side * 2;
    let elbowY = shY + 10;
    let handX = shX + r.facing * 5;
    let handY = shY + 17;

    if (r.phase === "sitting_idle") {
      elbowX = shX + side * 2.5;
      elbowY = shY + 10;
      handX = shX + r.facing * 6;
      handY = shY + 13;
    } else if (r.phase === "working_at_desk") {
      const typeOsc = Math.sin(t * 16 + side * 2) * 2.2;
      elbowX = shX + r.facing * 3;
      elbowY = shY + 9;
      handX = shX + r.facing * 9;
      handY = shY + 11 + typeOsc;
    } else if (isWalking) {
      const swing = (side === -1 ? 1 : -1) * Math.sin(r.walkPhase * 2) * 5;
      if (side === 1 && r.carrying) {
        elbowX = shX + r.facing * 4;
        elbowY = shY + 8;
        handX = shX + r.facing * 9;
        handY = shY + 6;
      } else {
        elbowX = shX + side * 2;
        elbowY = shY + 9 + swing * 0.4;
        handX = shX + swing;
        handY = shY + 18;
      }
    }

    ctx.fillStyle = "#334155";
    ctx.beginPath();
    ctx.arc(shX, shY, 3.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "#CBD5E1";
    ctx.lineWidth = 4.6;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(shX, shY);
    ctx.lineTo(elbowX, elbowY);
    ctx.stroke();

    ctx.fillStyle = "#334155";
    ctx.beginPath();
    ctx.arc(elbowX, elbowY, 2.4, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "#F1F5F9";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(elbowX, elbowY);
    ctx.lineTo(handX, handY);
    ctx.stroke();

    ctx.fillStyle = "#1E293B";
    ctx.beginPath();
    ctx.arc(handX, handY, 2.7, 0, Math.PI * 2);
    ctx.fill();

    if (side === 1 && r.carrying) {
      ctx.fillStyle = "#0F172A";
      ctx.strokeStyle = r.carrying;
      ctx.lineWidth = 1.6;
      drawRoundedRect(ctx, handX - 5, handY - 7, 12, 9, 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.lineWidth = 1;
  };

  drawArm(-1);
  drawArm(1);

  // BO'YIN VA SHLEM BOSH
  ctx.fillStyle = "#334155";
  ctx.fillRect(-3.2, -31, 6.4, 7);

  const headTurn = isBusy ? 0 : Math.sin(t * 0.7 + r.chairV) * 0.04;
  ctx.save();
  ctx.translate(0, -31);
  ctx.rotate(headTurn);

  const helmetGrad = ctx.createLinearGradient(-12, -20, 12, 0);
  helmetGrad.addColorStop(0, "#FFFFFF");
  helmetGrad.addColorStop(0.6, "#E2E8F0");
  helmetGrad.addColorStop(1, "#94A3B8");
  ctx.fillStyle = helmetGrad;
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 1.2;
  drawRoundedRect(ctx, -12, -20, 24, 19, 8.5);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#334155";
  drawRoundedRect(ctx, -14, -14, 3, 7, 1.5);
  ctx.fill();
  drawRoundedRect(ctx, 11, -14, 3, 7, 1.5);
  ctx.fill();

  ctx.fillStyle = "#090E1C";
  ctx.strokeStyle = isSleep ? "#475569" : meta.main;
  ctx.lineWidth = 1.3;
  drawRoundedRect(ctx, -9.5, -16, 19, 10.5, 4.5);
  ctx.fill();
  ctx.stroke();

  if (isSleep) {
    ctx.strokeStyle = "#64748B";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-6, -10.5);
    ctx.lineTo(-2.5, -10.5);
    ctx.moveTo(2.5, -10.5);
    ctx.lineTo(6, -10.5);
    ctx.stroke();
  } else {
    const blink = Math.sin(t * 1.1 + r.chairU * 3) > 0.985 ? 0.2 : 1;
    const look = r.facing * 1.3;
    ctx.save();
    ctx.translate(look, -10.8);
    ctx.scale(1, blink);
    ctx.fillStyle = status === "rate_limited" ? "#F59E0B" : "#38BDF8";
    ctx.beginPath();
    ctx.ellipse(-4, 0, 2.3, 2.3, 0, 0, Math.PI * 2);
    ctx.ellipse(4, 0, 2.3, 2.3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#FFFFFF";
    ctx.beginPath();
    ctx.arc(-3.5, -0.6, 0.7, 0, Math.PI * 2);
    ctx.arc(4.5, -0.6, 0.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();
  ctx.restore();
  ctx.restore();

  return { x: pos.x, y: pos.y - 34 + hipDrop };
}

function drawRobotBubble(
  ctx: CanvasRenderingContext2D,
  r: RobotState,
  selected: boolean,
  hovered: boolean,
) {
  const meta = ACCENT[r.id] || ACCENT.gemini;
  const isBusy =
    r.phase !== "sitting_idle" &&
    r.phase !== "sitting_down" &&
    r.phase !== "standing_up";
  if (!hovered && !selected && !isBusy) return;

  const pos = iso(r.u, r.v, 2);
  const hipDrop = r.sitFactor * 11;
  const tag = `${meta.title} · ${r.taskLabel}`;
  ctx.font = "700 9.5px ui-sans-serif, system-ui, sans-serif";
  const tw = ctx.measureText(tag).width + 16;
  const tagY = pos.y - 68 + hipDrop;

  ctx.fillStyle = "#0F172A";
  ctx.strokeStyle = selected ? "#FFCC00" : meta.main;
  ctx.lineWidth = 1.3;
  drawRoundedRect(ctx, pos.x - tw / 2, tagY, tw, 18, 5);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#FFFFFF";
  ctx.textAlign = "center";
  ctx.fillText(tag, pos.x, tagY + 12.5);
  ctx.lineWidth = 1;
}

export default function AiWorkshopScene({
  botStatus,
  playbookRulesCount,
  totalRequestsToday,
  lastActivityAt,
  providers,
  recentActivity = [],
  selectedId,
  flowMode,
  onFlowModeChange,
  onSelectProvider,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [statusLine, setStatusLine] = useState<string>(
    "Kutish rejimi — Telegramdan yangi so'rov kelganda robotlar ishga tushadi",
  );

  const providersRef = useRef(providers);
  providersRef.current = providers;
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const hoveredRef = useRef(hoveredId);
  hoveredRef.current = hoveredId;
  const statsRef = useRef({ botStatus, playbookRulesCount, totalRequestsToday });
  statsRef.current = { botStatus, playbookRulesCount, totalRequestsToday };

  const hitBoxesRef = useRef<HitBox[]>([]);
  const triggerQueueRef = useRef<{ providerId: string; kind: "text" | "vision"; label: string }[]>(
    [],
  );
  const seenEventIdRef = useRef<string | null>(null);

  const byId = useMemo(() => {
    const m: Record<string, AiProviderStatus> = {};
    for (const p of providers) m[p.id] = p;
    return m;
  }, [providers]);

  useEffect(() => {
    const latest = recentActivity[0];
    if (!latest) return;

    if (seenEventIdRef.current === null) {
      seenEventIdRef.current = latest.id;
      const ageMs = Date.now() - new Date(latest.created_at).getTime();
      if (ageMs >= 0 && ageMs <= 12000) {
        const pid =
          latest.provider === "katalog"
            ? "groq"
            : byId[latest.provider]
              ? latest.provider
              : "groq";
        const kind = latest.capability === "vision" ? "vision" : "text";
        triggerQueueRef.current.push({
          providerId: pid,
          kind,
          label:
            latest.provider === "katalog"
              ? "Telegram so'rovi: Katalog (0-token)"
              : `Telegram ${kind === "vision" ? "rasm" : "matn"} so'rovi → ${ACCENT[pid]?.title ?? pid}`,
        });
      }
      return;
    }

    if (latest.id !== seenEventIdRef.current) {
      seenEventIdRef.current = latest.id;
      const pid =
        latest.provider === "katalog"
          ? "groq"
          : byId[latest.provider]
            ? latest.provider
            : "groq";
      const kind = latest.capability === "vision" ? "vision" : "text";
      triggerQueueRef.current.push({
        providerId: pid,
        kind,
        label:
          latest.provider === "katalog"
            ? "Yangi Telegram xabari: Katalog javob berdi (0-token)"
            : `Yangi Telegram ${kind === "vision" ? "rasmi" : "xabari"} → ${ACCENT[pid]?.title ?? pid}`,
      });
    }
  }, [recentActivity, byId]);

  const prevFlowRef = useRef<DemoFlow>("auto");
  useEffect(() => {
    if (flowMode !== "auto" && prevFlowRef.current !== flowMode) {
      const pid = flowMode === "vision" ? "gemini" : "groq";
      triggerQueueRef.current.push({
        providerId: pid,
        kind: flowMode,
        label:
          flowMode === "vision"
            ? "Sinov: Telegramdan skrinshot keldi → Gemini AI tahlil qilmoqda"
            : "Sinov: Telegramdan matn keldi → Groq AI javob tayyorlamoqda",
      });
    }
    prevFlowRef.current = flowMode;
  }, [flowMode]);

  const triggerManualTest = (kind: "text" | "vision") => {
    onFlowModeChange(flowMode === kind ? "auto" : kind);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    let lastTs = performance.now();
    let elapsed = 0;

    // Simmetrik 2x2 stansiyalar joylashuvi (markaziy yo'lak bilan hech qanday kesishish yo'q!)
    const robots: RobotState[] = [
      {
        id: "gemini",
        u: 3.5,
        v: 2.65,
        chairU: 3.5,
        chairV: 2.65,
        deskU: 3.3,
        deskV: 2.25,
        facing: -1,
        sitFactor: 1,
        walkPhase: 0,
        phase: "sitting_idle",
        phaseTimer: 0,
        carrying: null,
        carryingLabel: "",
        taskLabel: "Kutishda",
      },
      {
        id: "groq",
        u: 8.1,
        v: 2.65,
        chairU: 8.1,
        chairV: 2.65,
        deskU: 7.9,
        deskV: 2.25,
        facing: -1,
        sitFactor: 1,
        walkPhase: 0,
        phase: "sitting_idle",
        phaseTimer: 0,
        carrying: null,
        carryingLabel: "",
        taskLabel: "Kutishda",
      },
      {
        id: "cloudflare",
        u: 3.5,
        v: 7.1,
        chairU: 3.5,
        chairV: 7.1,
        deskU: 3.3,
        deskV: 6.7,
        facing: -1,
        sitFactor: 1,
        walkPhase: 0,
        phase: "sitting_idle",
        phaseTimer: 0,
        carrying: null,
        carryingLabel: "",
        taskLabel: "Zaxira tayyor",
      },
      {
        id: "sambanova",
        u: 8.1,
        v: 7.1,
        chairU: 8.1,
        chairV: 7.1,
        deskU: 7.9,
        deskV: 6.7,
        facing: -1,
        sitFactor: 1,
        walkPhase: 0,
        phase: "sitting_idle",
        phaseTimer: 0,
        carrying: null,
        carryingLabel: "",
        taskLabel: "Kutishda (402)",
      },
    ];

    const signals: ActiveSignal[] = [];

    const moveToward = (r: RobotState, tu: number, tv: number, speed: number, dt: number): boolean => {
      const du = tu - r.u;
      const dv = tv - r.v;
      const dist = Math.hypot(du, dv);
      if (dist < 0.05) {
        r.u = tu;
        r.v = tv;
        return true;
      }
      const step = Math.min(dist, speed * dt);
      r.u += (du / dist) * step;
      r.v += (dv / dist) * step;
      r.facing = du - dv >= 0 ? 1 : -1;
      r.walkPhase += dt * 4.2;
      return false;
    };

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      elapsed += dt;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== LOGICAL_W * dpr || canvas.height !== LOGICAL_H * dpr) {
        canvas.width = LOGICAL_W * dpr;
        canvas.height = LOGICAL_H * dpr;
      }

      const provMap: Record<string, AiProviderStatus> = {};
      for (const p of providersRef.current) provMap[p.id] = p;

      if (triggerQueueRef.current.length > 0) {
        const job = triggerQueueRef.current.shift()!;
        const target = robots.find((r) => r.id === job.providerId);
        if (target && target.phase === "sitting_idle" && provMap[target.id]?.status !== "standby") {
          target.phase = "standing_up";
          target.phaseTimer = 0;
          target.carryingLabel = job.kind === "vision" ? "IMG" : "MSG";
          target.taskLabel = job.kind === "vision" ? "Rasm qabul qilinmoqda" : "Matn qabul qilinmoqda";
          setStatusLine(job.label);
          signals.push({
            fromU: 1.0,
            fromV: 4.35,
            toU: 5.75,
            toV: 4.35,
            progress: 0,
            color: ACCENT[target.id]?.main ?? "#0284C7",
            label: target.carryingLabel,
          });
        }
      }

      let anyBusy = false;
      for (const r of robots) {
        const status = provMap[r.id]?.status ?? "active";
        if (status === "standby") {
          r.phase = "sitting_idle";
          r.sitFactor = 1;
          r.u = r.chairU;
          r.v = r.chairV;
          r.carrying = null;
          r.taskLabel = "Kutishda (402)";
          continue;
        }

        if (r.phase === "sitting_idle") {
          r.sitFactor = 1;
          r.u = r.chairU;
          r.v = r.chairV;
          r.facing = -1;
          r.carrying = null;
          r.taskLabel = status === "rate_limited" ? "Limit (429)" : "Kutishda";
          continue;
        }

        anyBusy = true;

        if (r.phase === "standing_up") {
          r.sitFactor = Math.max(0, r.sitFactor - dt * 2.6);
          if (r.sitFactor <= 0) {
            r.phase = "walking_to_dispatch";
            r.taskLabel = "So'rovni olish";
          }
        } else if (r.phase === "walking_to_dispatch") {
          if (moveToward(r, 5.4, 4.35, 1.95, dt)) {
            r.carrying = ACCENT[r.id]?.main ?? "#0284C7";
            r.phase = "returning_to_desk";
            r.taskLabel = "Stolga qaytish";
          }
        } else if (r.phase === "returning_to_desk") {
          if (moveToward(r, r.deskU, r.deskV, 1.95, dt)) {
            r.phase = "working_at_desk";
            r.phaseTimer = 0;
            r.carrying = null;
            r.facing = -1;
            r.taskLabel = r.id === "gemini" ? "Skrinshot tahlili" : "Javob tayyorlanmoqda";
          }
        } else if (r.phase === "working_at_desk") {
          r.phaseTimer += dt;
          if (r.phaseTimer >= 2.6) {
            r.carrying = "#10B981";
            r.phase = "delivering_reply";
            r.taskLabel = "Javobni uzatish";
          }
        } else if (r.phase === "delivering_reply") {
          if (moveToward(r, 6.1, 4.35, 1.95, dt)) {
            r.carrying = null;
            signals.push({
              fromU: 5.75,
              fromV: 4.35,
              toU: 10.6,
              toV: 4.35,
              progress: 0,
              color: "#10B981",
              label: "OK ✓",
            });
            r.phase = "walking_to_chair";
            r.taskLabel = "Joyiga qaytish";
          }
        } else if (r.phase === "walking_to_chair") {
          if (moveToward(r, r.chairU, r.chairV, 1.8, dt)) {
            r.phase = "sitting_down";
            r.facing = -1;
          }
        } else if (r.phase === "sitting_down") {
          r.sitFactor = Math.min(1, r.sitFactor + dt * 2.5);
          if (r.sitFactor >= 1) {
            r.phase = "sitting_idle";
            r.taskLabel = "Kutishda";
            setStatusLine("Kutish rejimi — Telegramdan yangi so'rov kutilmoqda");
            onFlowModeChange("auto");
          }
        }
      }

      for (let i = signals.length - 1; i >= 0; i--) {
        signals[i].progress += dt * 0.95;
        if (signals[i].progress >= 1) signals.splice(i, 1);
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, LOGICAL_W, LOGICAL_H);

      drawOfficeArchitecture(
        ctx,
        statsRef.current.totalRequestsToday,
        statsRef.current.playbookRulesCount,
        anyBusy,
      );

      const hitBoxes: HitBox[] = [];
      const gemRobot = robots.find((r) => r.id === "gemini")!;
      const groqRobot = robots.find((r) => r.id === "groq")!;
      const cfRobot = robots.find((r) => r.id === "cloudflare")!;
      const snRobot = robots.find((r) => r.id === "sambanova")!;

      const drawQueue: { depth: number; draw: () => void }[] = [
        { depth: 1.2, draw: () => drawOfficePlant(ctx, 0.5, 0.5) },
        { depth: 2.1, draw: () => drawServerRack(ctx, 1.3, 0.35, elapsed, anyBusy) },
        { depth: 3.1, draw: () => drawServerRack(ctx, 2.25, 0.35, elapsed, anyBusy) },

        // Pod 1 (Orqa-chap): Gemini AI
        {
          depth: 4.5,
          draw: () =>
            drawOfficeDesk(
              ctx,
              2.65,
              1.4,
              1.7,
              0.78,
              ACCENT.gemini.main,
              gemRobot.phase === "working_at_desk",
              true,
              provMap.gemini?.status === "standby",
              selectedRef.current === "gemini",
              elapsed,
            ),
        },
        { depth: 6.15, draw: () => drawOfficeChair(ctx, 3.5, 2.65) },

        // Pod 2 (Orqa-o'ng): Groq AI
        {
          depth: 9.1,
          draw: () =>
            drawOfficeDesk(
              ctx,
              7.25,
              1.4,
              1.7,
              0.78,
              ACCENT.groq.main,
              groqRobot.phase === "working_at_desk",
              false,
              provMap.groq?.status === "standby",
              selectedRef.current === "groq",
              elapsed,
            ),
        },
        { depth: 10.75, draw: () => drawOfficeChair(ctx, 8.1, 2.65) },

        // Markaziy yo'lak: Telegram -> Marshrutlash stoli -> Javob
        {
          depth: 5.35,
          draw: () =>
            drawGatewayTerminal(
              ctx,
              1.0,
              4.35,
              "#0284C7",
              "TELEGRAM",
              "Kirish terminali",
              signals.some((s) => s.label !== "OK ✓"),
              "telegram",
            ),
        },
        { depth: 10.1, draw: () => drawDispatchDesk(ctx, anyBusy, statsRef.current.playbookRulesCount) },
        {
          depth: 14.95,
          draw: () =>
            drawGatewayTerminal(
              ctx,
              10.6,
              4.35,
              "#059669",
              "JAVOB",
              "Telegramga chiqish",
              signals.some((s) => s.label === "OK ✓"),
              "reply",
            ),
        },

        // Pod 3 (Old-chap): Cloudflare AI
        {
          depth: 9.0,
          draw: () =>
            drawOfficeDesk(
              ctx,
              2.65,
              5.9,
              1.7,
              0.78,
              ACCENT.cloudflare.main,
              cfRobot.phase === "working_at_desk",
              false,
              provMap.cloudflare?.status === "standby",
              selectedRef.current === "cloudflare",
              elapsed,
            ),
        },
        { depth: 10.6, draw: () => drawOfficeChair(ctx, 3.5, 7.1) },

        // Pod 4 (Old-o'ng): SambaNova AI
        {
          depth: 13.6,
          draw: () =>
            drawOfficeDesk(
              ctx,
              7.25,
              5.9,
              1.7,
              0.78,
              ACCENT.sambanova.main,
              snRobot.phase === "working_at_desk",
              false,
              provMap.sambanova?.status === "standby",
              selectedRef.current === "sambanova",
              elapsed,
            ),
        },
        { depth: 15.2, draw: () => drawOfficeChair(ctx, 8.1, 7.1) },

        { depth: 8.4, draw: () => drawOfficePlant(ctx, 0.5, 7.7) },
        { depth: 19.2, draw: () => drawOfficePlant(ctx, 11.2, 7.7) },
      ];

      for (const r of robots) {
        drawQueue.push({
          depth: r.u + r.v + 0.12,
          draw: () => {
            const center = drawHumanoidRobot(
              ctx,
              r,
              provMap[r.id],
              elapsed,
              selectedRef.current === r.id,
              hoveredRef.current === r.id,
            );
            hitBoxes.push({ id: r.id, x: center.x, y: center.y, r: 44 });
          },
        });
      }

      drawQueue.sort((a, b) => a.depth - b.depth);
      for (const item of drawQueue) item.draw();

      // Stansiya yozuv kartochkalari (doim tiniq, hech qanday mebel tagida qolib ketmaydi!)
      drawStationTag(
        ctx,
        3.5,
        3.3,
        "Gemini AI · Rasm tahlili",
        `${provMap.gemini?.today_requests ?? 0} so'rov • ${provMap.gemini?.avg_latency_ms ? (provMap.gemini.avg_latency_ms / 1000).toFixed(1) + "s" : "tayyor"}`,
        ACCENT.gemini.main,
        selectedRef.current === "gemini",
        provMap.gemini?.status === "standby",
      );
      drawStationTag(
        ctx,
        8.1,
        3.3,
        "Groq AI · Matn stoli",
        `${provMap.groq?.today_requests ?? 0} so'rov • ${provMap.groq?.avg_latency_ms ? (provMap.groq.avg_latency_ms / 1000).toFixed(1) + "s" : "tayyor"}`,
        ACCENT.groq.main,
        selectedRef.current === "groq",
        provMap.groq?.status === "standby",
      );
      drawStationTag(
        ctx,
        5.05,
        4.9,
        "MARSHRUTLASH",
        `Katalog: ${statsRef.current.playbookRulesCount} qoida`,
        "#662D91",
        anyBusy,
        false,
      );
      drawStationTag(
        ctx,
        3.5,
        7.75,
        "Cloudflare AI · Zaxira",
        `${provMap.cloudflare?.today_requests ?? 0} so'rov • tayyor`,
        ACCENT.cloudflare.main,
        selectedRef.current === "cloudflare",
        provMap.cloudflare?.status === "standby",
      );
      drawStationTag(
        ctx,
        8.1,
        7.75,
        "SambaNova AI",
        provMap.sambanova?.status === "standby" ? "Kutishda (balans 402)" : "Faol",
        ACCENT.sambanova.main,
        selectedRef.current === "sambanova",
        provMap.sambanova?.status === "standby",
      );

      for (const r of robots) {
        drawRobotBubble(ctx, r, selectedRef.current === r.id, hoveredRef.current === r.id);
      }

      hitBoxesRef.current = hitBoxes;

      // Harakatlanayotgan real so'rov signali
      for (const sg of signals) {
        const p = iso(lerp(sg.fromU, sg.toU, sg.progress), lerp(sg.fromV, sg.toV, sg.progress), 28);
        ctx.fillStyle = "#0F172A";
        ctx.strokeStyle = sg.color;
        ctx.lineWidth = 1.8;
        drawRoundedRect(ctx, p.x - 17, p.y - 10, 34, 20, 5);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = "#FFFFFF";
        ctx.font = "800 8.5px ui-monospace, monospace";
        ctx.textAlign = "center";
        ctx.fillText(sg.label, p.x, p.y + 3);
      }

      ctx.restore();
      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [onFlowModeChange]);

  function pickHit(e: React.MouseEvent<HTMLCanvasElement>): string | null {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * LOGICAL_W;
    const y = ((e.clientY - rect.top) / rect.height) * LOGICAL_H;
    for (const hb of hitBoxesRef.current) {
      if (Math.hypot(x - hb.x, y - hb.y) <= hb.r) return hb.id;
    }
    return null;
  }

  const activeProvider = selectedId ? byId[selectedId] : hoveredId ? byId[hoveredId] : null;

  return (
    <section className="relative overflow-hidden rounded-3xl border border-purple-200/80 bg-white shadow-card">
      {/* Yuqori toza boshqaruv paneli */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-purple-100 bg-gradient-to-r from-[#F7F4FC] via-white to-[#FFFDF7] px-5 py-3.5">
        <div className="flex items-center gap-3">
          <span className="relative flex h-2.5 w-2.5">
            <span
              className={`relative inline-flex h-2.5 w-2.5 rounded-full ${
                botStatus === "active" ? "bg-emerald-500" : "bg-amber-500"
              }`}
            />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold tracking-tight text-slate-900">
                VaksinaMed IT Ofisi — AI Robotlar Ishchi Xonasi
              </h2>
              <span className="rounded-md bg-purple-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#522178]">
                Oxirgi javob: {fmtShortTime(lastActivityAt)}
              </span>
            </div>
            <p className="text-xs text-slate-600">{statusLine}</p>
          </div>
        </div>

        {/* Sinov tugmalari */}
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-purple-200/70 bg-slate-50 p-1">
          <span
            className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold ${
              flowMode === "auto"
                ? "bg-emerald-100 text-emerald-800 ring-1 ring-emerald-300"
                : "text-slate-500"
            }`}
          >
            ● Jonli kuzatuv
          </span>
          <button
            type="button"
            onClick={() => triggerManualTest("text")}
            className={`rounded-lg px-3 py-1.5 text-[11px] font-semibold transition ${
              flowMode === "text"
                ? "bg-[#662D91] text-white shadow-sm"
                : "text-slate-700 hover:bg-purple-100/70"
            }`}
          >
            💬 Matn sinovi
          </button>
          <button
            type="button"
            onClick={() => triggerManualTest("vision")}
            className={`rounded-lg px-3 py-1.5 text-[11px] font-semibold transition ${
              flowMode === "vision"
                ? "bg-sky-600 text-white shadow-sm"
                : "text-slate-700 hover:bg-sky-100/70"
            }`}
          >
            📷 Rasm sinovi
          </button>
        </div>
      </div>

      {/* Yorug' va Tiniq 3D Izometrik IT Ofis Sahnasi */}
      <div className="relative w-full overflow-x-auto bg-gradient-to-b from-[#EDE9F5] via-[#E4DFEF] to-[#DBD4EA]">
        <canvas
          ref={canvasRef}
          onMouseMove={(e) => {
            const hit = pickHit(e);
            if (hit !== hoveredId) setHoveredId(hit);
          }}
          onMouseLeave={() => setHoveredId(null)}
          onClick={(e) => {
            const hit = pickHit(e);
            if (hit) onSelectProvider(hit);
          }}
          className={`mx-auto block h-auto min-w-[900px] w-full max-w-[1280px] ${
            hoveredId ? "cursor-pointer" : "cursor-default"
          }`}
        />
      </div>

      {/* Pastki stansiya inspektori */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-purple-100 bg-[#FAF8FE] px-5 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          {providers.map((p) => {
            const meta = ACCENT[p.id] || ACCENT.gemini;
            const active = selectedId === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onSelectProvider(p.id)}
                className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? "border-[#662D91] bg-[#662D91] text-white shadow-sm"
                    : "border-purple-200/80 bg-white text-slate-700 hover:border-[#662D91]/50 hover:bg-purple-50"
                }`}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{
                    backgroundColor:
                      p.status === "active"
                        ? "#10B981"
                        : p.status === "rate_limited"
                          ? "#F59E0B"
                          : p.status === "error"
                            ? "#F43F5E"
                            : "#94A3B8",
                  }}
                />
                <span>{meta.title}</span>
                <span className="font-mono text-[10px] opacity-75">
                  {p.today_requests > 0 ? `${p.today_requests}x` : p.status === "standby" ? "kutishda" : "tayyor"}
                </span>
              </button>
            );
          })}
        </div>

        {activeProvider ? (
          <div className="text-[11px] text-slate-700">
            <span className="font-bold text-[#662D91]">{activeProvider.name}:</span>{" "}
            {activeProvider.role} • Bugun{" "}
            <b className="text-slate-900">{fmtNum(activeProvider.today_requests)}</b> so&apos;rov •{" "}
            {activeProvider.daily_limit > 0
              ? `Qoldiq: ~${fmtNum(activeProvider.remaining_est ?? 0)} ${activeProvider.usage_unit}`
              : activeProvider.standby_note || "Zaxira holat"}
          </div>
        ) : (
          <div className="text-[11px] text-slate-500">
            So&apos;rov kelmasa robotlar kreslosida tinch o‘tiradi · Real Telegram xabarida avtomatik ishga tushadi
          </div>
        )}
      </div>
    </section>
  );
}
