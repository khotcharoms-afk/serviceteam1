// ตัวแสดงใบ OR ในหน้าเว็บ — วาดตามตำแหน่งจริงของไฟล์ Word (วัดจาก PDF ที่ Word export)
// ส่วนหัว (โลโก้ ที่อยู่ ชื่อฟอร์ม กล่อง Overtime Report Number) ไม่เปลี่ยน → ใช้รูป /or-head.png
// ส่วนตารางวาดด้วย HTML ฟอนต์ Angsana New ตัวหนา 14pt ตำแหน่ง tab / เส้นจุด / ระยะบรรทัดตามแม่แบบ
// หน่วยทั้งหมดเป็น pt (หน้า A4 = 595.32 × 841.92)

const PAGE_W = 595.32, PAGE_H = 841.92;
const FONT = `"Angsana New","AngsanaUPC","TH Sarabun New","TH SarabunPSK",serif`;
const SYM_FONT = `"Segoe UI Symbol","Segoe UI","Noto Sans Symbols 2",sans-serif`;
const FS = 14;            // ขนาดตัวอักษรในตาราง
const ASC = 0.888;        // ascent ของ Angsana New Bold → baseline = yMin + ASC*FS
const X0 = 53.4;          // จุดเริ่มข้อความในเซลล์ (ขอบตาราง 48 + ระยะขอบเซลล์ 5.4)
const T = (tw) => tw / 20; // twip → pt

// ตาราง
const TB = { left: 48, right: 556.5, top: 180.5, r1: 283.5, r2: 633.5, bottom: 731, mid: 302 };

const MONTH_TH = ["มกราคม","กุมภาพันธ์","มีนาคม","เมษายน","พฤษภาคม","มิถุนายน",
  "กรกฎาคม","สิงหาคม","กันยายน","ตุลาคม","พฤศจิกายน","ธันวาคม"];
const DOTS = "...............";

function clean(v) {
  if (v === undefined || v === null) return "";
  const s = String(v).trim();
  if (!s || s === "undefined" || s === "null" || s === "-") return "";
  return s;
}
function fmtDateTH(d) {
  const m = clean(d).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${parseInt(m[3])} ${MONTH_TH[parseInt(m[2]) - 1]} ${parseInt(m[1]) + 543}` : "";
}
function fmtTime(t) {
  const s = clean(t);
  const m = s.match(/^(\d{1,2})[:.](\d{2})/);
  return m ? `${m[1].padStart(2, "0")}.${m[2]}` : s;
}
const cleanProjectName = (n) => clean(n).replace(/^โครงการ\s*:?\s*/, "").replace(/\s+/g, " ").trim();

// ค่าที่ใส่ในฟอร์ม — ตรงกับ buildData ใน api/generate-or.js
function buildData(r, profile) {
  return {
    sid: clean(r.serviceId) ? "....." + clean(r.serviceId) : "",
    date: fmtDateTH(r.dateIn),
    cnt: clean(r.count) ? "....." + clean(r.count) : "",
    project: clean(r.orProjectName) || cleanProjectName(r.projectName),
    location: clean(r.location),
    timeIn: fmtTime(r.timeIn),
    timeOut: fmtTime(r.timeOut),
    desc: clean(r.desc).replace(/\s*\n\s*/g, " "),
    name: clean(profile?.nameTH) || clean(r.name) || DOTS,
    examiner: clean(r.examiner) || DOTS,
  };
}

const sigSrc = (s) => (typeof s === "string" ? s : s?.data) || "";
function loadImg(src) {
  return new Promise((ok) => {
    const im = new Image();
    im.onload = () => ok(im);
    im.onerror = () => ok(null);
    im.src = src;
  });
}
// ขนาดลายเซ็นเหมือนในไฟล์: สูง 36pt กว้างไม่เกิน 130pt
async function prepSigs(list) {
  const out = [];
  for (const s of Array.isArray(list) ? list : []) {
    const src = sigSrc(s);
    if (!/^data:image\/png;base64,/.test(src)) continue;
    const im = await loadImg(src);
    if (!im || !im.naturalWidth) continue;
    let h = 36, w = 36 * im.naturalWidth / im.naturalHeight;
    if (w > 130) { h = h * 130 / w; w = 130; }
    out.push({ src, w, h });
  }
  return out;
}

function el(tag, style, text) {
  const e = document.createElement(tag);
  Object.assign(e.style, style);
  if (text !== undefined) e.textContent = text;
  return e;
}

// ── วัดความกว้างข้อความ (ตัวหนา 14pt) ──
let measurer = null;
function textW(s, font = FONT) {
  if (!measurer) {
    measurer = el("span", { position: "absolute", visibility: "hidden", whiteSpace: "pre", fontWeight: "bold", fontSize: FS + "pt", left: "-9999px", top: "0" });
    document.body.appendChild(measurer);
  }
  measurer.style.fontFamily = font;
  measurer.textContent = s;
  return measurer.getBoundingClientRect().width * 0.75; // px → pt
}
// ข้อความที่มี ☐ ใช้ฟอนต์สัญลักษณ์
function segW(s) {
  return s.split(/(☐)/).reduce((w, p) => w + (p === "☐" ? textW(p, SYM_FONT) : p ? textW(p) : 0), 0);
}
function segNode(s) {
  const span = el("span", { whiteSpace: "pre" });
  s.split(/(☐)/).forEach((p) => {
    if (!p) return;
    if (p === "☐") span.appendChild(el("span", { fontFamily: SYM_FONT, fontWeight: "normal" }, p));
    else span.appendChild(document.createTextNode(p));
  });
  return span;
}
// เส้นจุดจาก x1 ถึง x2 (ชิดขวาเหมือน tab leader)
function leader(x1, x2) {
  const w = Math.max(0, x2 - x1);
  const d = el("span", { position: "absolute", left: x1 + "pt", width: w + "pt", overflow: "hidden", whiteSpace: "nowrap", direction: "rtl", textAlign: "left", lineHeight: "normal" });
  d.textContent = ".".repeat(Math.ceil(w / 2) + 4);
  return d;
}

// บรรทัดที่มี tab: parts = [ข้อความ, {pos, align, dot}, ข้อความ, ...] (pos เป็น pt จาก X0)
function tabLine(parts, yMin) {
  const line = el("div", { position: "absolute", left: X0 + "pt", top: "0", height: "0", lineHeight: "0" });
  line.dataset.base = String(yMin + ASC * FS);
  let x = 0;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (typeof p === "string") {
      if (!p) continue;
      const n = segNode(p);
      Object.assign(n.style, { position: "absolute", left: x + "pt" });
      line.appendChild(n);
      x += segW(p);
      continue;
    }
    // tab — ถ้าเลยจุด tab ไปแล้ว ใช้ tab มาตรฐานถัดไป (ทุก 36pt)
    let stop = p.pos;
    const next = parts[i + 1];
    const nextW = typeof next === "string" ? segW(next) : 0;
    if (p.align === "right") {
      const start = Math.max(x, stop - nextW);
      if (p.dot) line.appendChild(leader(x, start));
      x = start;
    } else {
      if (stop <= x) stop = Math.ceil((x + 0.01) / 36) * 36;
      if (p.dot) line.appendChild(leader(x, stop));
      x = stop;
    }
  }
  // จัด baseline ทีละชิ้น (ชิ้นที่มี ☐ คนละฟอนต์ ทำให้ baseline ของแต่ละชิ้นไม่เท่ากัน)
  const base = line.dataset.base;
  delete line.dataset.base;
  [...line.children].forEach((ch) => { ch.dataset.base = base; ch.style.top = "0"; });
  return line;
}

// วางบรรทัดให้ baseline ตรงตำแหน่ง (วัด baseline จริงของเบราว์เซอร์ แล้วเลื่อน)
function alignBaselines(page) {
  page.querySelectorAll("[data-base]").forEach((line) => {
    const want = parseFloat(line.dataset.base);
    const probe = el("span", { display: "inline-block", width: "0", height: "0", verticalAlign: "baseline" });
    line.insertBefore(probe, line.firstChild);
    const refTop = (line.offsetParent || page).getBoundingClientRect().top;
    const got = (probe.getBoundingClientRect().top - refTop) * 0.75 / (page._scale || 1);
    probe.remove();
    const cur = parseFloat(line.style.top) || 0;
    line.style.top = (cur + want - got) + "pt";
  });
}

function centerLine(text, cx, yMin) {
  const w = textW(text);
  const line = el("div", { position: "absolute", left: (cx - w / 2) + "pt", top: "0", height: "0", lineHeight: "0" });
  line.dataset.base = String(yMin + ASC * FS);
  line.appendChild(el("span", { position: "absolute", left: "0", whiteSpace: "pre" }, text));
  return line;
}

// ข้อความรายละเอียด: ขึ้นบรรทัดตามคำไทย ห้ามแยก ~2 คำสุดท้าย, บรรทัดละ 20pt, ท้ายข้อความมีเส้นจุดถึง tab ขวา
function descBlock(page, desc) {
  const LINE = 20, Y0 = 295.4, WIDTH = TB.right - X0, STOP = T(9940);
  const clip = el("div", { position: "absolute", left: TB.left + "pt", top: TB.r1 + "pt", width: (TB.right - TB.left) + "pt", height: (TB.r2 - TB.r1) + "pt", overflow: "hidden" });
  page.appendChild(clip);
  const offX = X0 - TB.left, offY = -TB.r1;
  const flow = el("div", { position: "absolute", left: offX + "pt", top: "0", width: WIDTH + "pt", lineHeight: LINE + "pt", whiteSpace: "pre-wrap", wordBreak: "normal", lineBreak: "strict" });
  flow.dataset.base = String(Y0 + ASC * FS + offY);
  flow.dataset.flow = "1";
  const label = document.createTextNode("Description/ รายละเอียด.....");
  flow.appendChild(label);
  // ช่วงท้าย ~15 ตัวอักษร / 2 คำ ไม่แยกบรรทัด (เหมือนในไฟล์)
  let head = desc, tail = "";
  try {
    const segs = [...new Intl.Segmenter("th", { granularity: "word" }).segment(desc)].map((x) => x.segment);
    let k = segs.length, len = 0, words = 0;
    while (k > 0 && (len < 15 || words < 2)) { const t = segs[--k]; len += t.length; if (/[฀-๿A-Za-z0-9]{2,}/.test(t)) words++; }
    head = segs.slice(0, k).join(""); tail = segs.slice(k).join("");
  } catch { /* เบราว์เซอร์เก่า: ไม่ล็อกท้าย */ }
  const textSpan = el("span", {});
  textSpan.appendChild(document.createTextNode(head));
  if (tail) textSpan.appendChild(el("span", { whiteSpace: "nowrap" }, tail));
  flow.appendChild(textSpan);
  clip.appendChild(flow);
  return { clip, flow, textSpan, LINE, Y0, STOP, offY };
}
function descLeaders(page, d) {
  const scale = page._scale || 1;
  const clipBox = d.clip.getBoundingClientRect();
  const range = document.createRange();
  range.selectNodeContents(d.flow);
  const rects = [...range.getClientRects()].filter((r) => r.width > 0 || r.height > 0);
  const last = rects[rects.length - 1];
  const toPt = (px) => px * 0.75 / scale;
  const lineTop = last ? toPt(last.top - clipBox.top) : 0;
  // บรรทัดที่ข้อความจบ (นับจากบรรทัดแรก)
  const firstTop = rects.length ? toPt(rects[0].top - clipBox.top) : lineTop;
  const idx = Math.round((lineTop - firstTop) / d.LINE);
  const endX = last ? toPt(last.right - clipBox.left) - (X0 - TB.left) : 0;
  const lines = Math.ceil((TB.r2 - d.Y0) / d.LINE) + 1;
  for (let i = idx; i < lines; i++) {
    const yMin = d.Y0 + i * d.LINE;
    const ln = el("div", { position: "absolute", left: (X0 - TB.left) + "pt", top: "0", height: "0", lineHeight: "0" });
    const ld = leader(i === idx ? endX : 0, d.STOP);
    ld.dataset.base = String(yMin + ASC * FS + d.offY);
    ld.style.top = "0";
    ln.appendChild(ld);
    d.clip.appendChild(ln);
  }
}

function buildPage(r, profile, ownSig, apvSig) {
  const v = buildData(r, profile);
  const page = el("div", {
    position: "relative", width: PAGE_W + "pt", height: PAGE_H + "pt", background: "#fff", color: "#000",
    fontFamily: FONT, fontWeight: "bold", fontSize: FS + "pt", overflow: "hidden", boxShadow: "0 2px 10px rgba(0,0,0,.35)",
    margin: "0 auto 16px",
  });
  page.className = "or-page";
  page.dataset.rid = r.id || "";
  const head = el("img", { position: "absolute", left: "0", top: "0", width: PAGE_W + "pt", height: "172pt" });
  head.src = "/or-head.png"; head.alt = "";
  page.appendChild(head);

  // กรอบตาราง
  const line = (x, y, w, h) => page.appendChild(el("div", { position: "absolute", left: x + "pt", top: y + "pt", width: w + "pt", height: h + "pt", background: "#000" }));
  const bw = 0.5;
  line(TB.left, TB.top, TB.right - TB.left, bw);
  line(TB.left, TB.r1, TB.right - TB.left, bw);
  line(TB.left, TB.r2, TB.right - TB.left, bw);
  line(TB.left, TB.bottom, TB.right - TB.left + bw, bw);
  line(TB.left, TB.top, bw, TB.bottom - TB.top);
  line(TB.right, TB.top, bw, TB.bottom - TB.top);
  line(TB.mid, TB.r2, bw, TB.bottom - TB.r2);

  // แถวที่ 1
  page.appendChild(tabLine(["เลขที่บริการ/Service ID" + v.sid, { pos: T(3500), dot: true }, "ลงวันที่....." + v.date,
    { pos: T(7200), dot: true }, "ครั้งที่" + v.cnt, { pos: T(9940), align: "right", dot: true }], 192.3));
  page.appendChild(tabLine(["ชื่อโครงการ/Project Name....." + v.project, { pos: T(5900), dot: true },
    "สถานที่ปฏิบัติงาน/Address ....." + v.location + "....."], 221.3));
  page.appendChild(tabLine(["สถานะ/Situation   ☐ Commissioning   ☐ Support", { pos: T(4700) }, "เวลาเข้า....." + v.timeIn,
    { pos: T(7200), dot: true }, "เวลาออก....." + v.timeOut, { pos: T(9940), align: "right", dot: true }], 255.3));

  // แถวที่ 2 รายละเอียด
  const d = descBlock(page, v.desc);

  // แถวที่ 3 ลงชื่อ
  const cxL = (X0 + TB.mid) / 2, cxR = (TB.mid + 5.4 + TB.right) / 2;
  const dotsSign = "ลงชื่อ.........................................................................";
  [[dotsSign, 654.4], ["(.........." + v.name + "..........)", 673.8], ["ผู้เข้าทำงาน/Service", 693.1]]
    .forEach(([t, y]) => page.appendChild(centerLine(t, cxL, y)));
  [[dotsSign, 654.4], ["(.........." + v.examiner + "..........)", 673.8], ["ผู้ตรวจสอบการเข้าทำงาน/ Examiners", 693.1]]
    .forEach(([t, y]) => page.appendChild(centerLine(t, cxR, y)));
  // ลายเซ็น: มุมซ้ายบน = คอลัมน์ + 115pt, ย่อหน้า "ลงชื่อ" − 22pt (ตามแม่แบบ)
  const sigImg = (s, x) => {
    const im = el("img", { position: "absolute", left: x + "pt", top: "630.85pt", width: s.w + "pt", height: s.h + "pt" });
    im.src = s.src; im.alt = "";
    page.appendChild(im);
  };
  if (ownSig) sigImg(ownSig, X0 + 115);
  if (apvSig) sigImg(apvSig, TB.mid + 5.4 + 115);
  return { page, d };
}

// วาดทุกหน้าลงใน container — คืนค่าความกว้าง (px) ของหน้า
export async function renderOR(container, { records, record, profile = {}, approvals = [] }) {
  const all = (records || (record ? [record] : [])).slice()
    .sort((a, b) => `${a.dateIn || ""} ${a.timeIn || ""}`.localeCompare(`${b.dateIn || ""} ${b.timeIn || ""}`));
  try { await document.fonts?.load(`bold ${FS}pt "Angsana New"`); } catch { /* ไม่มีฟอนต์ก็ใช้ตัวสำรอง */ }
  const own = await prepSigs(profile.signatures);
  const apv = await Promise.all(approvals.map((a) => prepSigs(a?.signatures || (a?.signature ? [a.signature] : []))));
  const apvUse = approvals.map(() => 0);
  container.innerHTML = "";
  const built = all.map((r, i) => {
    const ai = Number.isInteger(r.approvalIdx) ? r.approvalIdx : -1;
    const list = ai >= 0 ? apv[ai] || [] : [];
    const a = list.length ? list[apvUse[ai]++ % list.length] : null;
    const b = buildPage(r, profile, own.length ? own[i % own.length] : null, a);
    container.appendChild(b.page);
    return b;
  });
  // คำนวณตำแหน่งที่ต้องวัดจากเบราว์เซอร์ (ต้องอยู่ใน DOM แล้ว)
  const scaleOf = (p) => p.getBoundingClientRect().width / (PAGE_W / 0.75) || 1;
  built.forEach(({ page, d }) => { page._scale = scaleOf(page); descLeaders(page, d); alignBaselines(page); });
  return { width: PAGE_W / 0.75 };
}
