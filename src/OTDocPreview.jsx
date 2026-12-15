import { useEffect, useRef, useState } from "react";

// ดูเอกสารจริง (ใบ OR .docx / หน้าปก .xlsx) ที่สร้างจาก API เดียวกับตอน Export — แสดงในหน้าเว็บ + ดาวน์โหลดได้
export default function OTDocPreview({ c, kind, request, filename, onClose }) {
  const boxRef = useRef(null);
  const wrapRef = useRef(null);
  const [state, setState] = useState("loading");
  const [blob, setBlob] = useState(null);
  const [zoom, setZoom] = useState(1);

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
          const { renderAsync } = await import("docx-preview");
          await renderAsync(b, box, null, { inWrapper: true, ignoreLastRenderedPageBreak: true, breakPages: true });
          width = box.querySelector("section")?.offsetWidth || 794;
        } else {
          const { renderXlsx } = await import("./xlsxPreview.js");
          width = (await renderXlsx(await b.arrayBuffer(), box)).width + 32;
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
        <button onClick={() => setZoom((z) => Math.max(0.3, +(z - 0.1).toFixed(2)))} style={btn}>−</button>
        <span style={{ fontSize: 12, color: c.text500, width: 40, textAlign: "center" }}>{Math.round(zoom * 100)}%</span>
        <button onClick={() => setZoom((z) => Math.min(2, +(z + 0.1).toFixed(2)))} style={btn}>+</button>
        <button onClick={download} disabled={!blob} style={{ ...btn, background: c.ink, color: c.onInk, border: "none", opacity: blob ? 1 : 0.5 }}>ดาวน์โหลด</button>
      </div>
      <div ref={wrapRef} style={{ flex: 1, overflow: "auto", background: "#6b7280", padding: 8 }}>
        {state !== "ok" && (
          <div style={{ color: "#fff", textAlign: "center", padding: 48, fontSize: 14 }}>
            {state === "loading" ? "กำลังสร้างเอกสาร..." : state}
          </div>
        )}
        <div style={{ zoom, visibility: state === "ok" ? "visible" : "hidden", height: state === "ok" ? "auto" : 0, overflow: state === "ok" ? "visible" : "hidden", width: "fit-content", margin: "0 auto",
          background: kind === "or" ? "transparent" : "#fff", padding: kind === "or" ? 0 : 16 }}>
          <div ref={boxRef}/>
        </div>
      </div>
    </div>
  );
}
