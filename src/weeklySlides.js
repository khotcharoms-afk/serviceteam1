// สร้างสไลด์รายสัปดาห์ (1920×1080) แบบเดียวกับใน Weekly Update ของ Canva: ตาราง + กราฟแท่ง
// วาดด้วย canvas ล้วน ๆ ได้ PNG คมชัด ลากใส่ Canva ได้เลย — ไม่แตะไฟล์ Canva หลัก

export const DAYS = ["จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์", "อาทิตย์"];
const W = 1920, H = 1080;
const PURPLE = "#46336b";
const FONT = "'Noto Sans Thai', sans-serif";
const BAR_COLORS = ["#4f7ff5", "#ad91f3", "#f3b56c", "#ffd84f", "#ef7178", "#e87cc6", "#5ad2d4", "#5fc77f", "#8f6bd8", "#ff9f43"];

// ── กลุ่มสไลด์ตามที่ทีมใช้ใน Weekly Update (Canva) ──
const norm = (x) => String(x || "").toLowerCase().replace(/[\s_.\-()]/g, "");
export const SLIDE_GROUPS = [
  { title: (n) => `METTBOT - ARL ${n} STATION`, match: (name) => /^arl/i.test(name.trim()) },
  { title: () => "METTBOT - ALL SITE SERVICE", names: ["DAD_BB_SC80", "PDR_LPN_Prod", "PDR_LPN_OPMM", "VIBHA_BKK_SC50S", "RAV_CHM", "RAM2_SC50S", "KKP_ASOKE"] },
  { title: () => "METTBOT - ALL SITE SERVICE", names: ["SCB_East", "SCB_West", "THAMC_FL1", "THAMC_FL2", "THAMC_FL4", "THAMC_FL5", "SP_Srinakarin", "AMATA"] },
  { title: () => "METTBOT - ALL SITE SERVICE", names: ["CP MEJI", "AOTGA_FL.B_East", "AOTGA_FL.B_West", "AOTGA_FL.2_West"] },
  { title: () => "METTBOT MIX1 - ALL SITE SERVICE", names: ["SET RatchadaA", "SET RatchadaB", "SET RatchadaC", "SET (Ratchada FL.BB)", "SET (Ratchada TowerA โถง)", "SET (Ratchada TowerA Fl5,6,9,26)", "SET Northpark1", "SET Northpark2", "SCB_HQ", "VIBHA_LCB"] },
];
const groupOf = (name) => SLIDE_GROUPS.findIndex((g) => (g.match ? g.match(name) : g.names.some((n) => norm(n) === norm(name))));

// target ตั้งต้น (ตาม Weekly Update ใน Canva) — ไซต์ที่ไม่มีในนี้/เป็น 0 = ไม่มี target
export const DEFAULT_TARGETS = {
  "ARL - Ban Thap Chang": 3292, "ARL - Hua Mak": 2910, "ARL - Lat Krabang": 2593, "ARL - Makkasan": 6610,
  "ARL - Phaya Thai": 3779, "ARL - Ramkhamhaeng": 3300, "ARL - Ratchaprarop": 2520, "ARL - Suvarnabhumi": 4779,
  DAD_BB_SC80: 5000, PDR_LPN_Prod: 1118, PDR_LPN_OPMM: 250, VIBHA_BKK_SC50S: 125, RAV_CHM: 800, RAM2_SC50S: 575, KKP_ASOKE: 600,
  SCB_East: 800, SCB_West: 800, THAMC_FL1: 600, THAMC_FL2: 600, THAMC_FL4: 600, THAMC_FL5: 600, SP_Srinakarin: 800, AMATA: 800,
  "CP MEJI": 800,
  "SET RatchadaA": 600, "SET RatchadaB": 600, "SET RatchadaC": 600, "SET (Ratchada FL.BB)": 600, "SET (Ratchada TowerA โถง)": 600, "SET (Ratchada TowerA Fl5,6,9,26)": 600, "SET Northpark1": 600, "SET Northpark2": 600, SCB_HQ: 600, VIBHA_LCB: 600,
};
export function targetFor(name, saved = {}) {
  const k = Object.keys(saved).find((x) => norm(x) === norm(name)) ?? Object.keys(DEFAULT_TARGETS).find((x) => norm(x) === norm(name));
  const v = k === undefined ? null : Number(saved[k] ?? DEFAULT_TARGETS[k]);
  return v > 0 ? v : null;
}
// target จากชีตมาก่อน ถ้าชีตไม่มีใช้ค่าที่ตั้งไว้ในระบบ
export function applyTargets(columns, saved) {
  return columns.map((c) => ({ ...c, targetSource: c.target ? "sheet" : "setting", target: c.target || targetFor(c.name, saved) }));
}

export function groupColumns(columns) {
  const byKey = {}; const order = [];
  for (const col of columns) {
    const gi = groupOf(col.name);
    const key = gi >= 0 ? gi : "other";
    if (!byKey[key]) { byKey[key] = []; order.push(key); }
    byKey[key].push(col);
  }
  const out = [];
  for (const key of order) {
    const cols = byKey[key];
    const base = key === "other" ? "METTBOT - ALL SITE SERVICE" : SLIDE_GROUPS[key].title(cols.length);
    const parts = Math.ceil(cols.length / 8);
    for (let p = 0; p < parts; p++) {
      out.push({ id: `${key}-${p}`, title: base, cols: cols.slice(Math.ceil((cols.length / parts) * p), Math.ceil((cols.length / parts) * (p + 1))) });
    }
  }
  return out;
}

// หมายเหตุของช่อง: "" | "*" | "**" | "***" | "หยุด"
export const MARKS = ["", "*", "**", "***", "หยุด"];
export const markOf = (marks, col, di) => marks[`${col.name}|${di}`] ?? col.cells[di].mark ?? "";
const DEFAULT_NOTE = { "*": "* = Operation ติดหน้างาน", "**": "** = สภาพอากาศแปรปรวน", "***": "*** = Startup issue" };
export function defaultNote(group, marks) {
  const used = new Set(group.cols.flatMap((c) => c.cells.map((_, di) => markOf(marks, c, di))));
  const parts = ["*", "**", "***"].filter((m) => used.has(m)).map((m) => DEFAULT_NOTE[m]);
  return parts.length ? `หมายเหตุ ${parts.join(" / ")}` : "";
}

export const below = (col, i) => col.target !== null && col.cells[i].value !== null && col.cells[i].value < col.target;

let logoImg = null;
function loadLogo() {
  if (logoImg) return Promise.resolve(logoImg);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => { logoImg = img; resolve(img); };
    img.onerror = () => resolve(null);
    img.src = "/templates/metthier-logo.png";
  });
}
export async function prepare() {
  try { await Promise.all([document.fonts.load(`700 40px ${FONT}`), document.fonts.load(`400 20px ${FONT}`), document.fonts.load(`600 20px ${FONT}`)]); } catch { /* ใช้ฟอนต์สำรอง */ }
  await loadLogo();
}

function frame(ctx, title) {
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, W, H);
  if (logoImg) { const w = 230, h = (logoImg.height / logoImg.width) * w; ctx.drawImage(logoImg, 55, 38, w, h); }
  ctx.fillStyle = PURPLE; ctx.font = `700 54px ${FONT}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(title, W / 2, 132);
}

function fitText(ctx, text, maxW, size, weight = 600) {
  let s = size;
  do { ctx.font = `${weight} ${s}px ${FONT}`; s -= 1; } while (ctx.measureText(text).width > maxW && s > 12);
}

// ── ตาราง ──
export function drawTable(ctx, group, marks = {}, note) {
  frame(ctx, group.title);
  const cols = group.cols;
  const hasTarget = cols.some((c) => c.target !== null);
  const x0 = 190, x1 = W - 190, dayW = 230;
  const cw = (x1 - x0 - dayW) / cols.length;
  const y0 = 205, hh = 96, rh = hasTarget ? 68 : 74;
  const rows = DAYS.length + (hasTarget ? 1 : 0);
  ctx.lineWidth = 1.5; ctx.strokeStyle = "#555";
  const cell = (x, y, w, h, fill) => { ctx.fillStyle = fill; ctx.fillRect(x, y, w, h); ctx.strokeRect(x, y, w, h); };
  // หัวตาราง
  cell(x0, y0, dayW, hh, "#cfcfcf");
  ctx.fillStyle = "#111"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  fitText(ctx, "สถานี / ไซต์", dayW - 20, 26, 700); ctx.fillText("สถานี / ไซต์", x0 + dayW / 2, y0 + hh / 2);
  cols.forEach((c, i) => {
    const x = x0 + dayW + i * cw;
    cell(x, y0, cw, hh, "#cfcfcf");
    const [a, b] = c.name.includes(" - ") ? c.name.split(/\s+-\s+/, 2) : [c.name, ""];
    ctx.fillStyle = "#111";
    if (b) {
      fitText(ctx, a, cw - 16, 22); ctx.fillText(a, x + cw / 2, y0 + hh / 2 - 16);
      fitText(ctx, b, cw - 16, 22); ctx.fillText(b, x + cw / 2, y0 + hh / 2 + 16);
    } else { fitText(ctx, a, cw - 16, 22); ctx.fillText(a, x + cw / 2, y0 + hh / 2); }
  });
  // วัน
  DAYS.forEach((d, di) => {
    const y = y0 + hh + di * rh;
    cell(x0, y, dayW, rh, "#0b4f8f");
    ctx.fillStyle = "#fff"; ctx.font = `700 24px ${FONT}`; ctx.fillText(d, x0 + dayW / 2, y + rh / 2);
    cols.forEach((c, i) => {
      const x = x0 + dayW + i * cw;
      cell(x, y, cw, rh, "#fff");
      const v = c.cells[di].value;
      const mk = markOf(marks, c, di);
      ctx.fillStyle = below(c, di) || mk === "หยุด" ? "#e01b1b" : "#111";
      ctx.font = `700 25px ${FONT}`;
      ctx.fillText(mk === "หยุด" ? "หยุด" : v === null ? "-" : `${mk}${v}`, x + cw / 2, y + rh / 2);
    });
  });
  // target
  if (hasTarget) {
    const y = y0 + hh + DAYS.length * rh;
    cell(x0, y, dayW, rh, "#00f000");
    ctx.fillStyle = "#111"; ctx.font = `700 24px ${FONT}`; ctx.fillText("TARGET", x0 + dayW / 2, y + rh / 2);
    cols.forEach((c, i) => {
      const x = x0 + dayW + i * cw;
      cell(x, y, cw, rh, "#00f000");
      ctx.fillStyle = "#111"; ctx.font = `700 27px ${FONT}`;
      ctx.fillText(c.target === null ? "-" : String(c.target), x + cw / 2, y + rh / 2);
    });
  }
  // คำอธิบายใต้ตาราง
  let y = y0 + hh + rows * rh + 42;
  ctx.fillStyle = PURPLE; ctx.font = `400 30px ${FONT}`;
  ctx.fillText("สรุปผลการทำงานของหุ่นยนต์ของแต่ละไซต์ (หน่วยเป็นตร.ม.)", W / 2, y);
  ctx.fillStyle = "#e01b1b";
  const text = note === undefined ? defaultNote(group, marks) : note;
  for (const line of String(text || "").split("\n").filter((l) => l.trim())) { y += 42; ctx.fillText(line.trim(), W / 2, y); }
}

// ── กราฟแท่ง: วัน dayIdx (เช่น [0,1,2]) แต่ละวันมีแท่งของทุกไซต์ ──
export function drawChart(ctx, group, dayIdx) {
  frame(ctx, group.title);
  const cols = group.cols;
  const px0 = 120, px1 = W - 60, py0 = 330, py1 = 1000;
  // legend
  ctx.textBaseline = "middle"; ctx.textAlign = "left"; ctx.font = `400 21px ${FONT}`;
  const items = cols.map((c, i) => ({ c, w: ctx.measureText(c.name).width + 46, color: BAR_COLORS[i % BAR_COLORS.length] }));
  const lines = [[]]; let lw = 0;
  for (const it of items) { if (lw + it.w > px1 - px0 && lines.at(-1).length) { lines.push([]); lw = 0; } lines.at(-1).push(it); lw += it.w; }
  lines.forEach((line, li) => {
    const total = line.reduce((s, it) => s + it.w, 0);
    let x = (W - total) / 2; const y = 240 + li * 34;
    for (const it of line) {
      ctx.fillStyle = it.color; ctx.beginPath(); ctx.arc(x + 9, y, 8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#333"; ctx.fillText(it.c.name, x + 24, y); x += it.w;
    }
  });
  // สเกล
  const maxV = Math.max(1, ...cols.flatMap((c) => dayIdx.map((d) => c.cells[d].value || 0)));
  const step = [500, 1000, 2000, 2500, 5000, 10000, 20000].find((s) => maxV / s <= 6) || 50000;
  // เผื่อที่ด้านบนให้ตัวเลขแนวตั้ง
  const top = Math.ceil((maxV * (cols.length * dayIdx.length > 30 ? 1.12 : 1)) / step) * step;
  const yOf = (v) => py1 - (v / top) * (py1 - py0);
  ctx.textAlign = "right"; ctx.font = `400 20px ${FONT}`;
  for (let v = 0; v <= top; v += step) {
    const y = yOf(v);
    ctx.strokeStyle = "#e6e6e6"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(px0, y); ctx.lineTo(px1, y); ctx.stroke();
    ctx.fillStyle = "#333"; ctx.fillText(v >= 1000 ? `${v / 1000}K` : String(v), px0 - 14, y);
  }
  // แท่ง
  const gw = (px1 - px0) / dayIdx.length;
  const gap = cols.length * dayIdx.length > 30 ? 3 : 6;
  const bw = Math.min(64, (gw * 0.88) / cols.length - gap);
  dayIdx.forEach((d, gi) => {
    const gx = px0 + gi * gw + (gw - cols.length * (bw + gap)) / 2;
    cols.forEach((c, i) => {
      const v = c.cells[d].value || 0;
      const x = gx + i * (bw + gap), y = yOf(v);
      ctx.fillStyle = BAR_COLORS[i % BAR_COLORS.length];
      const r = Math.min(6, bw / 2, (py1 - y) / 2);
      ctx.beginPath(); ctx.moveTo(x, py1); ctx.lineTo(x, y + r); ctx.arcTo(x, y, x + r, y, r); ctx.lineTo(x + bw - r, y); ctx.arcTo(x + bw, y, x + bw, y + r, r); ctx.lineTo(x + bw, py1); ctx.closePath(); ctx.fill();
      if (c.cells[d].value !== null) {
        // ต่ำกว่า target = ตัวเลขสีแดงตัวหนา
        const low = below(c, d);
        ctx.fillStyle = low ? "#e01b1b" : "#222";
        if (bw < 34) {
          // แท่งแคบ (ทั้งสัปดาห์ในหน้าเดียว): เขียนตัวเลขแนวตั้งเหนือแท่ง
          ctx.save(); ctx.translate(x + bw / 2, y - 6); ctx.rotate(-Math.PI / 2);
          ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.font = `${low ? 700 : 400} 16px ${FONT}`;
          ctx.fillText(v.toLocaleString(), 0, 0); ctx.restore();
        } else {
          ctx.textAlign = "center"; ctx.textBaseline = "bottom";
          ctx.font = `${low ? 700 : 400} ${bw < 40 ? 15 : 18}px ${FONT}`; ctx.fillText(v.toLocaleString(), x + bw / 2, y - 6);
        }
      }
    });
    ctx.fillStyle = "#222"; ctx.textAlign = "center"; ctx.textBaseline = "top"; ctx.font = `700 21px ${FONT}`;
    ctx.fillText(DAYS[d], px0 + gi * gw + gw / 2, py1 + 12);
  });
  ctx.strokeStyle = "#999"; ctx.beginPath(); ctx.moveTo(px0, py1); ctx.lineTo(px1, py1); ctx.stroke();
}

// รายการสไลด์ทั้งหมดของสัปดาห์: ต่อกลุ่ม = ตาราง + กราฟทั้งสัปดาห์ (จ.–อา.)
export function slideList(groups) {
  return groups.flatMap((g, gi) => [
    { id: `${g.id}-t`, group: g, kind: "table", label: `${g.title} · ตาราง` },
    { id: `${g.id}-c`, group: g, kind: "chart", days: [0, 1, 2, 3, 4, 5, 6], label: `${g.title} · กราฟทั้งสัปดาห์` },
  ]);
}
export function renderSlide(canvas, slide, marks, notes = {}) {
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (slide.kind === "table") drawTable(ctx, slide.group, marks, notes[slide.group.id]); else drawChart(ctx, slide.group, slide.days);
}
