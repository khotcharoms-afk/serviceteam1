// แสดงไฟล์ .xlsx (ชีตแรก) เป็น HTML ให้หน้าตาใกล้ของจริง: ความกว้างคอลัมน์ ความสูงแถว เซลล์ผสาน
// ฟอนต์ เส้นขอบ สีพื้น การจัดวาง และรูป (เช่นลายเซ็น) — ใช้ดูตัวอย่างในเว็บ ไม่ได้แก้ไฟล์

// ความกว้างคอลัมน์แบบ Excel: ใช้ความกว้างตัวเลขของฟอนต์ปกติของไฟล์ (max digit width)
let MDW = 7;
const colPx = (w) => Math.trunc(((256 * (w || 8.43) + Math.trunc(128 / MDW)) / 256) * MDW);
function digitWidth(name, sizePt) {
  try {
    const c = document.createElement("canvas").getContext("2d");
    c.font = `${sizePt * 4 / 3}px "${name}"`;
    return Math.round(Math.max(...[..."0123456789"].map((d) => c.measureText(d).width))) || 7;
  } catch { return 7; }
}
const fontCss = (name) => `${name ? `'${name.replace(/'/g, "")}',` : ""}'Angsana New','Tahoma','Noto Sans Thai',sans-serif`;
const rowPx = (h) => Math.round((h || 15) * 4 / 3);

// สีธีมของไฟล์ (ลำดับดัชนีแบบ Excel: lt1, dk1, lt2, dk2, accent1–6)
let THEME = ["FFFFFF", "000000", "E7E6E6", "44546A", "4472C4", "ED7D31", "A5A5A5", "FFC000", "5B9BD5", "70AD47"];
function loadTheme(wb) {
  const xml = wb?._themes?.theme1;
  if (!xml) return;
  const get = (tag) => {
    const m = new RegExp(`<a:${tag}>[\\s\\S]*?(?:srgbClr val="([0-9A-Fa-f]{6})"|lastClr="([0-9A-Fa-f]{6})")`).exec(xml);
    return m ? (m[1] || m[2]).toUpperCase() : null;
  };
  const order = ["lt1", "dk1", "lt2", "dk2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6"];
  THEME = order.map((t, i) => get(t) || THEME[i]);
}
function tintHex(hex, tint) {
  if (!tint) return hex;
  return hex.match(/../g).map((h) => {
    const c = parseInt(h, 16);
    const v = tint > 0 ? c + (255 - c) * tint : c * (1 + tint);
    return Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0");
  }).join("");
}
const argb = (c) => {
  const v = c?.argb;
  if (v && typeof v === "string") return "#" + (v.length === 8 ? v.slice(2) : v);
  if (c && Number.isInteger(c.theme) && THEME[c.theme]) return "#" + tintHex(THEME[c.theme], c.tint || 0);
  return null;
};

const BORDER_W = { thin: 1, hair: 1, dotted: 1, dashed: 1, medium: 2, mediumDashed: 2, thick: 3, double: 3 };
const borderCss = (b) => {
  if (!b || !b.style) return "none";
  const w = BORDER_W[b.style] || 1;
  const kind = b.style === "double" ? "double" : /dash/.test(b.style) ? "dashed" : b.style === "dotted" ? "dotted" : "solid";
  return `${w}px ${kind} ${argb(b.color) || "#000"}`;
};

const pad = (n) => String(n).padStart(2, "0");
function fmtValue(cell) {
  let v = cell.value;
  if (v && typeof v === "object" && !(v instanceof Date)) {
    if ("result" in v) v = v.result;
    else if (v.richText) return v.richText.map((t) => t.text).join("");
    else if ("text" in v) return String(v.text);
    else return "";
  }
  if (v === null || v === undefined) return "";
  if (v instanceof Date) {
    const d = v;
    const date = `${d.getUTCFullYear()}-${d.getUTCMonth() + 1}-${d.getUTCDate()}`;
    return /h/.test(cell.numFmt || "") ? `${date} ${d.getUTCHours()}:${pad(d.getUTCMinutes())}` : date;
  }
  return String(v);
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export async function renderXlsx(buffer, container) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.worksheets[0];
  loadTheme(wb);
  // ฟอนต์ปกติของไฟล์ (เซลล์ว่างไกลๆ ได้สไตล์ปกติ) → ใช้คำนวณความกว้างคอลัมน์
  const nf = ws.getCell(1000, 200).font || {};
  try { await document.fonts?.load(`${(nf.size || 11) * 4 / 3}px "${nf.name || "Calibri"}"`); } catch { /* ไม่มีฟอนต์ */ }
  MDW = digitWidth(nf.name || "Calibri", nf.size || 11);

  // ขอบเขตที่จะแสดง: ช่วงพิมพ์ ถ้าไม่มีใช้แถว/คอลัมน์สุดท้ายที่มีค่า เส้นขอบ หรือสีพื้น
  let maxR = 0, maxC = 0;
  const pa = ws.pageSetup?.printArea;
  const m = pa && /([A-Z]+)(\d+):\$?([A-Z]+)\$?(\d+)/.exec(String(pa).replace(/\$/g, "").split(",")[0]);
  const colNum = (s) => s.split("").reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
  if (m) { maxR = +m[4]; maxC = colNum(m[3]); }
  else {
    ws.eachRow({ includeEmpty: false }, (row, r) => {
      row.eachCell({ includeEmpty: true }, (cell, c) => {
        const st = cell.style || {};
        if (cell.value !== null && cell.value !== undefined && cell.value !== "" || st.border?.top || st.border?.bottom || st.fill?.fgColor) {
          maxR = Math.max(maxR, r); maxC = Math.max(maxC, c);
        }
      });
    });
  }

  // เซลล์ผสาน
  const span = {}, covered = new Set();
  for (const rng of ws.model.merges || []) {
    const mm = /([A-Z]+)(\d+):([A-Z]+)(\d+)/.exec(rng);
    if (!mm) continue;
    const c1 = colNum(mm[1]), r1 = +mm[2], c2 = colNum(mm[3]), r2 = +mm[4];
    span[`${r1}:${c1}`] = { rs: r2 - r1 + 1, cs: c2 - c1 + 1, r2, c2 };
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) if (r !== r1 || c !== c1) covered.add(`${r}:${c}`);
  }

  const widths = [], heights = [];
  const defW = ws.properties?.defaultColWidth, defH = ws.properties?.defaultRowHeight;
  for (let c = 1; c <= maxC; c++) widths.push(ws.getColumn(c).hidden ? 0 : colPx(ws.getColumn(c).width || defW));
  for (let r = 1; r <= maxR; r++) heights.push(ws.getRow(r).hidden ? 0 : rowPx(ws.getRow(r).height || defH));
  const totalW = widths.reduce((a, b) => a + b, 0);
  const totalH = heights.reduce((a, b) => a + b, 0);

  let html = `<table style="border-collapse:collapse;table-layout:fixed;width:${totalW}px;font-family:${fontCss(nf.name)};color:#000;background:#fff">`;
  html += "<colgroup>" + widths.map((w) => `<col style="width:${w}px">`).join("") + "</colgroup>";
  for (let r = 1; r <= maxR; r++) {
    html += `<tr style="height:${heights[r - 1]}px">`;
    for (let c = 1; c <= maxC; c++) {
      const key = `${r}:${c}`;
      if (covered.has(key)) continue;
      const cell = ws.getCell(r, c);
      const sp = span[key];
      const st = cell.style || {};
      const f = st.font || {};
      const a = st.alignment || {};
      // เส้นขอบของเซลล์ผสาน: ขวา/ล่างมาจากเซลล์มุมขวาล่าง
      const brCell = sp ? ws.getCell(sp.r2, sp.c2) : cell;
      const b = st.border || {}, bb = brCell.style?.border || {};
      // ข้อความไม่ตัดบรรทัดล้นไปช่องข้างที่ว่างได้ เหมือนใน Excel
      const next = !sp && c < maxC ? ws.getCell(r, c + 1).value : 1;
      const spill = !a.wrapText && !sp && (next === null || next === undefined || next === "");
      const fill = st.fill?.type === "pattern" && st.fill.pattern === "solid" ? argb(st.fill.fgColor) : null;
      const css = [
        "padding:0 2px", spill ? "overflow:visible;position:relative;z-index:1" : "overflow:hidden",
        `white-space:${a.wrapText ? "pre-wrap" : "nowrap"}`,
        `text-align:${a.horizontal === "centerContinuous" ? "center" : a.horizontal || (typeof cell.value === "number" ? "right" : "left")}`,
        `vertical-align:${a.vertical === "middle" ? "middle" : a.vertical === "top" ? "top" : "bottom"}`,
        `font-size:${(f.size || 11) * 4 / 3}px`, f.name ? `font-family:${fontCss(f.name)}` : "",
        f.bold ? "font-weight:700" : "", f.italic ? "font-style:italic" : "", f.underline ? "text-decoration:underline" : "",
        argb(f.color) ? `color:${argb(f.color)}` : "",
        fill ? `background:${fill}` : "",
        `border-top:${borderCss(b.top)}`, `border-left:${borderCss(b.left)}`,
        `border-bottom:${borderCss(bb.bottom || b.bottom)}`, `border-right:${borderCss(bb.right || b.right)}`,
        "line-height:1.15",
      ].filter(Boolean).join(";");
      html += `<td${sp ? ` rowspan="${sp.rs}" colspan="${sp.cs}"` : ""} style="${css}">${esc(fmtValue(cell))}</td>`;
    }
    html += "</tr>";
  }
  html += "</table>";

  // วางตารางก่อน แล้ววัดตำแหน่งแถวจริงในหน้าเว็บ (แถวอาจสูงกว่าใน Excel เพราะฟอนต์) เพื่อให้รูปอยู่ตรงแถวเดียวกับใน Excel
  container.innerHTML = `<div style="position:relative;width:${totalW}px">${html}</div>`;
  const wrap = container.firstChild;
  const trs = wrap.querySelectorAll("tr");
  const rowTop = (i) => (trs[i] ? trs[i].offsetTop : (trs.length ? trs[trs.length - 1].offsetTop + trs[trs.length - 1].offsetHeight : 0));
  const rowH = (i) => (trs[i] ? trs[i].offsetHeight : heights[i] || 0);

  // รูปลอย (ลายเซ็น ฯลฯ)
  const offX = (col) => { const i = Math.floor(col); return widths.slice(0, i).reduce((a, b) => a + b, 0) + (col - i) * (widths[i] || 0); };
  const offY = (row) => { const i = Math.floor(row); return rowTop(i) + (row - i) * rowH(i); };
  let imgs = "";
  for (const im of ws.getImages()) {
    const media = wb.getImage(Number(im.imageId));
    if (!media) continue;
    const ext = media.extension || "png";
    const b64 = media.base64 || (media.buffer ? btoa(Array.from(new Uint8Array(media.buffer), (x) => String.fromCharCode(x)).join("")) : "");
    if (!b64) continue;
    const tl = im.range.tl, br = im.range.br;
    const x = offX(tl.nativeCol + (tl.nativeColOff || 0) / 9525 / (widths[tl.nativeCol] || 1));
    const y = offY(tl.nativeRow + (tl.nativeRowOff || 0) / 9525 / (rowH(tl.nativeRow) || 1));
    let w = im.range.ext?.width, h = im.range.ext?.height;
    if ((!w || !h) && br) {
      w = offX(br.nativeCol + (br.nativeColOff || 0) / 9525 / (widths[br.nativeCol] || 1)) - x;
      h = offY(br.nativeRow + (br.nativeRowOff || 0) / 9525 / (rowH(br.nativeRow) || 1)) - y;
    }
    const src = /^data:/.test(b64) ? b64 : `data:image/${ext};base64,${b64}`;
    imgs += `<img src="${src}" style="position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px">`;
  }

  wrap.insertAdjacentHTML("beforeend", imgs);

  // จัดเป็นหน้ากระดาษแบบตอนพิมพ์: ขนาดกระดาษ แนวนอน/ตั้ง ระยะขอบ ย่อให้พอดีความกว้าง และจัดกึ่งกลาง
  const ps = ws.pageSetup || {};
  const A4 = [793.7, 1122.5], LETTER = [816, 1056];
  let [pw, ph] = ps.paperSize === 1 ? LETTER : A4;
  if (ps.orientation === "landscape") [pw, ph] = [ph, pw];
  const mg = ps.margins || { left: 0.7, right: 0.7, top: 0.75, bottom: 0.75 };
  const contentW = totalW, contentH = wrap.offsetHeight || totalH;
  const availW = pw - (mg.left + mg.right) * 96;
  let scale = (ps.scale || 100) / 100;
  if (ps.fitToPage) {
    scale = ps.fitToWidth ? Math.min(1, availW / contentW) : 1;
    if (ps.fitToHeight) scale = Math.min(scale, (ph - (mg.top + mg.bottom) * 96) / contentH);
  }
  const left = ps.horizontalCentered ? (pw - contentW * scale) / 2 : mg.left * 96;
  const top = mg.top * 96;
  const pageH = Math.max(ph, top + contentH * scale + mg.bottom * 96);
  const page = document.createElement("div");
  page.style.cssText = `position:relative;width:${pw}px;height:${pageH}px;background:#fff;box-shadow:0 2px 10px rgba(0,0,0,.35);overflow:hidden`;
  wrap.style.cssText += `;position:absolute;left:${left}px;top:${top}px;transform:scale(${scale});transform-origin:0 0`;
  container.appendChild(page);
  page.appendChild(wrap);
  return { width: pw, height: pageH };
}
