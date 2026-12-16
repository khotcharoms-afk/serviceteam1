import { useEffect, useRef, useState } from "react";
import { uiPrompt } from "./components/Dialogs.jsx";

const PAGE_W = 595.32, PAGE_H = 841.92; // ขนาดหน้าใบ OR (pt)
const RED = "#dc2626";

// ดูเอกสารจริง (ใบ OR .docx / หน้าปก .xlsx) ที่สร้างจาก API เดียวกับตอน Export — แสดงในหน้าเว็บ + ดาวน์โหลดได้
// marks: จุดที่หัวหน้าวงไว้บนใบ OR [{recordId, x, y, w, h, note}] (pt) — onMarksChange มี = วงเพิ่ม/ลบได้
export default function OTDocPreview({ c, kind, request, filename, onClose, marks, onMarksChange }) {
  const boxRef = useRef(null);
  const wrapRef = useRef(null);
  const [state, setState] = useState("loading");
  const [blob, setBlob] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [drawMode, setDrawMode] = useState(false);
  const canMark = kind === "or" && !!onMarksChange;
  const marksRef = useRef(marks || []);
  marksRef.current = marks || [];

  // วาดกรอบที่วงไว้ทับบนแต่ละหน้า + ลากตีกรอบใหม่ (โหมดวง)
  useEffect(() => {
    if (state !== "ok" || kind !== "or" || !boxRef.current) return;
    const pages = [...boxRef.current.querySelectorAll(".or-page")];
    const offs = [];
    pages.forEach((page) => {
      page.querySelector(".or-marks")?.remove();
      const rid = page.dataset.rid;
      const layer = document.createElement("div");
      layer.className = "or-marks";
      layer.style.cssText = `position:absolute;inset:0;z-index:5;${drawMode ? "cursor:crosshair;touch-action:none;" : "pointer-events:none;"}`;
      page.appendChild(layer);
      const all = marksRef.current;
      all.forEach((m, mi) => {
        if (m.recordId !== rid) return;
        const n = all.slice(0, mi + 1).filter((x) => x.recordId === rid).length;
        const box = document.createElement("div");
        box.style.cssText = `position:absolute;left:${m.x}pt;top:${m.y}pt;width:${m.w}pt;height:${m.h}pt;border:2pt solid ${RED};border-radius:5pt;background:rgba(220,38,38,.07);box-sizing:border-box;pointer-events:none`;
        const tag = document.createElement("div");
        tag.style.cssText = `position:absolute;left:-2pt;bottom:100%;margin-bottom:2pt;background:${RED};color:#fff;font:600 9pt/1.3 system-ui,sans-serif;padding:1pt 5pt;border-radius:4pt;white-space:nowrap;max-width:360pt;overflow:hidden;text-overflow:ellipsis;pointer-events:auto`;
        tag.textContent = `${n}${m.note ? ` ${m.note}` : ""}`;
        tag.title = m.note || "";
        if (onMarksChange) {
          const x = document.createElement("span");
          x.textContent = " ✕";
          x.title = "ลบกรอบนี้";
          x.style.cssText = "cursor:pointer;margin-left:4pt;font-weight:700";
          x.onpointerdown = (e) => e.stopPropagation();
          x.onclick = (e) => { e.stopPropagation(); onMarksChange(marksRef.current.filter((_, i) => i !== mi)); };
          tag.appendChild(x);
        }
        box.appendChild(tag);
        layer.appendChild(box);
      });
      if (!drawMode) return;
      const toPt = (e) => {
        const r = page.getBoundingClientRect();
        return { x: (e.clientX - r.left) / r.width * PAGE_W, y: (e.clientY - r.top) / r.height * PAGE_H };
      };
      let start = null, temp = null;
      const down = (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        start = toPt(e);
        temp = document.createElement("div");
        temp.style.cssText = `position:absolute;border:2pt dashed ${RED};border-radius:5pt;background:rgba(220,38,38,.07);pointer-events:none`;
        layer.appendChild(temp);
        layer.setPointerCapture?.(e.pointerId);
        e.preventDefault();
      };
      const rect = (e) => {
        const p = toPt(e);
        return { x: Math.min(p.x, start.x), y: Math.min(p.y, start.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) };
      };
      const move = (e) => {
        if (!start) return;
        const q = rect(e);
        Object.assign(temp.style, { left: q.x + "pt", top: q.y + "pt", width: q.w + "pt", height: q.h + "pt" });
      };
      const up = async (e) => {
        if (!start) return;
        const q = rect(e);
        start = null;
        if (q.w < 6 || q.h < 6) { temp.remove(); return; }
        const note = await uiPrompt("จุดนี้ต้องแก้อะไร (ไม่บังคับ)");
        temp.remove();
        if (note === null) return;
        const r1 = (v) => Math.round(v * 10) / 10;
        onMarksChange([...marksRef.current, { recordId: rid, x: r1(q.x), y: r1(q.y), w: r1(q.w), h: r1(q.h), note: (note || "").trim().slice(0, 200) }]);
      };
      layer.addEventListener("pointerdown", down);
      layer.addEventListener("pointermove", move);
      layer.addEventListener("pointerup", up);
      offs.push(() => { layer.removeEventListener("pointerdown", down); layer.removeEventListener("pointermove", move); layer.removeEventListener("pointerup", up); });
    });
    return () => offs.forEach((f) => f());
  }, [state, kind, marks, drawMode, onMarksChange]);

  useEffect(() => {
    let dead = false;
    (async () => {
      try {
        const res = await fetch(kind === "or" ? "/api/generate-or" : "/api/generate-ot", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request),
        });
        if (!res.ok) throw new Error((await res.text()).slice(0, 200));
        const b = await res.blob();
        if (dead) return;
        setBlob(b);
        const box = boxRef.current;
        let width;
        if (kind === "or") {
          // วาดใบ OR เองตามตำแหน่งจริงของไฟล์ Word (ไฟล์ .docx ยังใช้สำหรับปุ่มดาวน์โหลด)
          const { renderOR } = await import("./orPreview.js");
          width = (await renderOR(box, request)).width + 16;
        } else {
          const { renderXlsx } = await import("./xlsxPreview.js");
          width = (await renderXlsx(await b.arrayBuffer(), box)).width + 16;
        }
        if (dead) return;
        const avail = (wrapRef.current?.clientWidth || window.innerWidth) - 16;
        setZoom(Math.min(1, avail / width));
        setState("ok");
      } catch (e) {
        if (!dead) setState("ดูเอกสารไม่สำเร็จ: " + e.message);
      }
    })();
    return () => { dead = true; };
  }, [kind, request]);

  function download() {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename; a.click();
    URL.revokeObjectURL(url);
  }

  const btn = { background: c.card, border: `1px solid ${c.border}`, color: c.text900, borderRadius: 8, height: 32,
    padding: "0 12px", fontSize: 13, fontWeight: 500, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap" };
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 700, background: "rgba(0,0,0,.6)", display: "flex", flexDirection: "column" }}>
      <div style={{ background: c.card, color: c.text900, borderBottom: `1px solid ${c.border}`, height: 52, flexShrink: 0,
        display: "flex", alignItems: "center", gap: 8, padding: "0 12px" }}>
        <button onClick={onClose} style={{ ...btn, border: "none" }}>← ปิด</button>
        <div style={{ fontSize: 14, fontWeight: 600, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {kind === "or" ? "ใบ OR" : "หน้าปก OT"}
        </div>
        {canMark && (
          <button onClick={() => setDrawMode((v) => !v)} disabled={state !== "ok"}
            style={{ ...btn, ...(drawMode ? { background: RED, color: "#fff", border: "none" } : { color: RED, borderColor: RED }) }}>
            {drawMode ? "เสร็จ" : "วงจุดที่ต้องแก้"}{marks?.length ? ` (${marks.length})` : ""}
          </button>
        )}
        <button onClick={() => setZoom((z) => Math.max(0.3, +(z - 0.1).toFixed(2)))} style={btn}>−</button>
        <span style={{ fontSize: 12, color: c.text500, width: 40, textAlign: "center" }}>{Math.round(zoom * 100)}%</span>
        <button onClick={() => setZoom((z) => Math.min(2, +(z + 0.1).toFixed(2)))} style={btn}>+</button>
        <button onClick={download} disabled={!blob} style={{ ...btn, background: c.ink, color: c.onInk, border: "none", opacity: blob ? 1 : 0.5 }}>ดาวน์โหลด</button>
      </div>
      {(drawMode || (!canMark && marks?.length > 0)) && (
        <div style={{ background: drawMode ? RED : "#fef2f2", color: drawMode ? "#fff" : RED, fontSize: 13, padding: "8px 12px", flexShrink: 0, fontWeight: 500 }}>
          {drawMode ? "ลากตีกรอบตรงจุดที่ต้องแก้ (กี่จุดก็ได้) · กด ✕ ที่ป้ายเพื่อลบ · เสร็จแล้วกด \"เสร็จ\"" : `หัวหน้าวงจุดที่ต้องแก้ไว้ ${marks.length} จุด (กรอบแดง)`}
        </div>
      )}
      <div ref={wrapRef} style={{ flex: 1, overflow: "auto", background: "#6b7280", padding: 8 }}>
        {state !== "ok" && (
          <div style={{ color: "#fff", textAlign: "center", padding: 48, fontSize: 14 }}>
            {state === "loading" ? "กำลังสร้างเอกสาร..." : state}
          </div>
        )}
        <div style={{ zoom, visibility: state === "ok" ? "visible" : "hidden", height: state === "ok" ? "auto" : 0, overflow: state === "ok" ? "visible" : "hidden", width: "fit-content", margin: "0 auto",
          background: "transparent", padding: 0 }}>
          <div ref={boxRef}/>
        </div>
      </div>
    </div>
  );
}
