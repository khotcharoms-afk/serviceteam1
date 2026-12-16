import { useEffect, useMemo, useState, lazy, Suspense } from "react";
import { db } from "./firebase.js";
import { collection, onSnapshot, doc, setDoc, updateDoc, deleteDoc, query, where, writeBatch } from "firebase/firestore";
import { uiAlert, uiConfirm, uiPrompt } from "./components/Dialogs.jsx";
const OTDocPreview = lazy(() => import("./OTDocPreview.jsx"));

// ฟิลด์ที่ใบ OR / หน้าปกใช้ — เก็บไว้กับชุดที่ส่ง ให้หัวหน้าเปิดดูเอกสารจริงได้ (หัวหน้าอ่าน otRecords ของคนอื่นไม่ได้)
const DOC_FIELDS = ["serviceId", "count", "orProjectName", "projectName", "projectCode", "location", "desc", "examiner",
  "dateIn", "dateOut", "timeIn", "timeOut", "hours", "remark", "name"];
const PROFILE_FIELDS = ["nameTH", "empId", "position", "dept", "division", "supervisor", "supervisorOT", "staff", "signatures"];
const MONTH_TH = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];

// ── ส่ง OT ให้หัวหน้า (admin/dev) ตรวจ + อนุมัติด้วยลายเซ็น ──
// otSubmissions/{id}: เจ้าของส่งเป็นชุดตามช่วงวันที่ → admin/dev อนุมัติ (แนบลายเซ็นของตัวเอง) หรือส่งกลับให้แก้ (เลือกรายการที่ต้องแก้ได้ → ไฮไลต์ให้เจ้าของเห็น)
// ลายเซ็นหัวหน้าไปอยู่ช่อง "ผู้ตรวจสอบการเข้าทำงาน" ของใบ OR เฉพาะรายการที่อนุมัติแล้วและยังไม่ถูกแก้หลังอนุมัติ

const APPROVER_ROLES = ["admin", "dev"];
export const isApprover = (u, approverUids = []) => APPROVER_ROLES.includes(u?.role) || approverUids.includes(u?.id || u?.uid);

// ผู้อนุมัติที่กำหนด (settings/otApproval.approverUids) — แจ้งเตือนไปที่คนเหล่านี้ ถ้ายังไม่กำหนดแจ้ง admin/dev ทั้งหมด
export function useOTApprovers() {
  const [uids, setUids] = useState([]);
  useEffect(() => onSnapshot(doc(db, "settings", "otApproval"),
    (d) => setUids(d.exists() ? (d.data().approverUids || []) : []), () => setUids([])), []);
  return uids;
}
const notifyTargets = (users, approverUids, exceptUid) =>
  (approverUids.length ? users.filter((u) => approverUids.includes(u.id)) : users.filter((u) => APPROVER_ROLES.includes(u.role)))
    .filter((u) => u.id !== exceptUid);

// ค่าที่ใช้เช็คว่ารายการถูกแก้หลังส่ง/อนุมัติหรือไม่
export function fingerprint(r) {
  return [r.dateIn, r.timeIn, r.timeOut, r.hours, r.orProjectName || r.projectName, r.location, r.desc, r.serviceId, r.count]
    .map((v) => String(v ?? "").trim()).join("|");
}

// ชื่อผู้ตรวจสอบตรงกับผู้อนุมัติไหม — ตัดคำนำหน้า แล้วเทียบชื่อต้น (ไม่สนนามสกุลที่สะกดต่างกัน)
const nameKey = (n) => String(n || "").trim().replace(/^(นางสาว|นาง|นาย|น\.ส\.|คุณ|mr\.?|mrs\.?|ms\.?|miss)\s*/i, "")
  .split(/\s+/)[0].toLowerCase();
export function examinerMatches(examiner, approverName) {
  const a = nameKey(examiner), b = nameKey(approverName);
  return !!a && !!b && a === b;
}

// ผู้อนุมัติต้องมีลายเซ็นอย่างน้อยกี่แบบ (ใบ OR สลับใช้ทีละแบบ)
export const MIN_APPROVER_SIGS = 3;

const sigSrc = (s) => (typeof s === "string" ? s : s?.data) || "";

// รอบเบิกตั้งต้น: 16 เดือนก่อน → 15 เดือนนี้ (ถ้าวันนี้เลยวันที่ 15 ไปแล้ว ใช้รอบที่จบ 15 เดือนหน้า)
export function defaultCycle(today = new Date()) {
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const end = new Date(today.getFullYear(), today.getMonth() + (today.getDate() > 15 ? 1 : 0), 15);
  const start = new Date(end.getFullYear(), end.getMonth() - 1, 16);
  return { from: iso(start), to: iso(end) };
}

// สถานะของรายการ OT หนึ่งรายการ จากชุดที่ส่งไป (ล่าสุดก่อน)
export function approvalOf(r, submissions) {
  const subs = submissions.filter((s) => (s.records || []).some((x) => x.id === r.id))
    .sort((a, b) => (b.submittedAt || "").localeCompare(a.submittedAt || ""));
  const s = subs[0];
  if (!s) return null;
  const snap = s.records.find((x) => x.id === r.id);
  const changed = snap.fp !== fingerprint(r);
  if (s.status === "approved") return { status: changed ? "changed" : "approved", sub: s };
  if (s.status === "pending") return { status: changed ? "changed" : "pending", sub: s };
  // ส่งกลับแก้: รายการที่หัวหน้าเลือกไว้ = ต้องแก้ (แก้แล้ว = รอส่งใหม่)
  const flagged = (s.fixIds || []).includes(r.id);
  if (flagged) return { status: changed ? "fixed" : "fix", sub: s, note: s.fixNotes?.[r.id] || "" };
  return { status: "rejected", sub: s };
}

export const STATUS_LABEL = {
  pending: { text: "รอตรวจ", tone: "warn" },
  approved: { text: "อนุมัติแล้ว", tone: "ok" },
  rejected: { text: "ส่งกลับแก้", tone: "danger" },
  fix: { text: "ต้องแก้", tone: "danger" },
  fixed: { text: "แก้แล้ว — ส่งใหม่", tone: "warn" },
  changed: { text: "แก้หลังส่ง — ส่งใหม่", tone: "warn" },
};

// ชุดที่ส่ง: ของตัวเอง + (ถ้าเป็นหัวหน้า) ของทุกคน
export function useOTSubmissions(uid, approver) {
  const [mine, setMine] = useState([]);
  const [all, setAll] = useState([]);
  useEffect(() => {
    if (!uid) return;
    const u1 = onSnapshot(query(collection(db, "otSubmissions"), where("ownerUid", "==", uid)),
      (snap) => setMine(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), (e) => console.warn("otSubmissions mine", e));
    let u2 = () => {};
    if (approver) {
      u2 = onSnapshot(collection(db, "otSubmissions"),
        (snap) => setAll(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), (e) => console.warn("otSubmissions all", e));
    }
    return () => { u1(); u2(); };
  }, [uid, approver]);
  return { mine, all };
}

async function notify(list) {
  if (!list.length) return;
  const b = writeBatch(db);
  list.forEach((n, i) => b.set(doc(db, "notifications", `${Date.now()}${i}${n.toUid.slice(0, 4)}`), {
    type: "ot-approval", toUid: n.toUid, toName: n.toName || "", fromName: n.fromName || "",
    message: n.message, createdAt: new Date().toISOString(), read: false,
  }));
  await b.commit().catch((e) => console.warn("notify", e));
  list.forEach((n) => fetch("/api/send-notification", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ toUid: n.toUid, title: n.title, body: n.message }),
  }).catch(() => {}));
}

const fmtDate = (d) => { if (!d) return ""; const [y, m, dd] = d.split("-"); return `${dd}/${m}/${parseInt(y) + 543}`; };
const fmtTs = (t) => (t ? new Date(t).toLocaleString("th-TH", { dateStyle: "short", timeStyle: "short" }) : "");

function useStyles(c) {
  const btn = { background: c.card, border: `1px solid ${c.border}`, color: c.text900, borderRadius: 8, height: 36,
    padding: "0 14px", fontSize: 13, fontWeight: 500, cursor: "pointer", fontFamily: "inherit", display: "inline-flex",
    alignItems: "center", gap: 6, whiteSpace: "nowrap" };
  return {
    btn,
    btnPrimary: { ...btn, background: c.ink, border: "none", color: c.onInk },
    btnDanger: { ...btn, color: c.danger },
    card: { background: c.card, border: `1px solid ${c.border}`, borderRadius: 8 },
    field: { height: 36, border: `1px solid ${c.border}`, borderRadius: 8, padding: "0 12px", fontSize: 13,
      fontFamily: "inherit", background: c.card, color: c.text900, outline: "none", width: "100%", boxSizing: "border-box" },
    lbl: { fontSize: 12, color: c.text500, fontWeight: 500, marginBottom: 8, display: "block" },
  };
}

export function StatusBadge({ status, c }) {
  const s = STATUS_LABEL[status];
  if (!s) return null;
  const col = c[s.tone] || c.text500;
  return (
    <span style={{ fontSize: 11, fontWeight: 600, color: col, border: `1px solid ${col}`, borderRadius: 999,
      padding: "1px 8px", whiteSpace: "nowrap" }}>{s.text}</span>
  );
}

function Overlay({ children, onClose, c, maxWidth = 560 }) {
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 600, background: "rgba(0,0,0,.5)",
      display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: c.card, color: c.text900, border: `1px solid ${c.border}`,
        borderRadius: 12, width: "100%", maxWidth, maxHeight: "90vh", overflow: "auto", padding: 24,
        boxShadow: "0 16px 48px rgba(0,0,0,.16)", boxSizing: "border-box" }}>
        {children}
      </div>
    </div>
  );
}

// rows ของชุดที่ส่ง — pick: หัวหน้าติ๊กรายการที่ต้องแก้ / flagged: รายการที่ถูกสั่งแก้ (ไฮไลต์)
function RecordTable({ rows, c, pick, flagged }) {
  return (
    <div style={{ border: `1px solid ${c.border}`, borderRadius: 8, overflow: "hidden" }}>
      {rows.map((r, i) => {
        const on = pick ? pick.ids.includes(r.id) : (flagged?.ids || []).includes(r.id);
        const note = pick ? pick.notes[r.id] : flagged?.notes?.[r.id];
        return (
        <div key={r.id} style={{ display: "flex", gap: 12, padding: "10px 12px", fontSize: 13,
          borderTop: i ? `1px solid ${c.border}` : "none", alignItems: "flex-start",
          background: on ? `${c.danger}14` : "transparent", boxShadow: on ? `inset 3px 0 0 ${c.danger}` : "none" }}>
          {pick && (
            <input type="checkbox" checked={on} onChange={() => pick.toggle(r.id)} title="ติ๊กรายการที่ต้องแก้"
              style={{ marginTop: 3, accentColor: c.danger, flexShrink: 0, cursor: "pointer" }}/>
          )}
          <div style={{ width: 92, flexShrink: 0 }}>
            <div style={{ fontWeight: 600 }}>{fmtDate(r.dateIn)}</div>
            <div style={{ fontSize: 12, color: c.text500 }}>{r.timeIn}–{r.timeOut}</div>
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 500 }}>{r.project || "ไม่ระบุโครงการ"}</div>
            {r.desc && <div style={{ fontSize: 12, color: c.text500, marginTop: 2, lineHeight: 1.5 }}>{r.desc}</div>}
            {r.examiner && <div style={{ fontSize: 12, color: c.text400, marginTop: 2 }}>ผู้ตรวจสอบ {r.examiner}</div>}
            {pick && on && (
              <input value={note || ""} onChange={(e) => pick.setNote(r.id, e.target.value)} placeholder="ต้องแก้อะไร (ไม่บังคับ)"
                style={{ marginTop: 6, width: "100%", boxSizing: "border-box", fontSize: 12, padding: "5px 8px", borderRadius: 6,
                  border: `1px solid ${c.danger}`, background: c.card || "transparent", color: c.text900, fontFamily: "inherit", outline: "none" }}/>
            )}
            {!pick && on && (
              <div style={{ fontSize: 12, color: c.danger, marginTop: 4, fontWeight: 600 }}>ต้องแก้{note ? `: ${note}` : ""}</div>
            )}
          </div>
          <div style={{ fontWeight: 600, color: c.ink, whiteSpace: "nowrap" }}>{r.hours} ชม.</div>
        </div>
        );
      })}
    </div>
  );
}

// ── เจ้าของ: ส่งตรวจ ──
export function SubmitOTModal({ c, records, profile, currentUser, users, submissions, approverUids = [], onClose }) {
  const st = useStyles(c);
  const uid = currentUser?.id || currentUser?.uid;
  const [range, setRange] = useState(defaultCycle);
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const list = records.filter((r) => { const d = (r.dateIn || "").slice(0, 10); return d >= range.from && d <= range.to; })
    .sort((a, b) => `${a.dateIn} ${a.timeIn}`.localeCompare(`${b.dateIn} ${b.timeIn}`));
  const total = list.reduce((s, r) => s + (Number(r.hours) || 0), 0);
  const waiting = list.filter((r) => approvalOf(r, submissions)?.status === "pending").length;

  async function send() {
    if (!list.length) return;
    if (waiting && !(await uiConfirm(`มี ${waiting} รายการที่รอตรวจอยู่แล้ว ส่งซ้ำเป็นชุดใหม่?\n\nชุดใหม่จะใช้แทนของเดิม`))) return;
    setSending(true);
    try {
      const id = `${uid}_${Date.now()}`;
      const ownerName = profile.nameTH?.trim() || currentUser?.name || "";
      await setDoc(doc(db, "otSubmissions", id), {
        ownerUid: uid, ownerName, from: range.from, to: range.to, note: note.trim(),
        records: list.map((r) => ({
          ...Object.fromEntries(DOC_FIELDS.filter((k) => r[k] !== undefined && r[k] !== null).map((k) => [k, r[k]])),
          id: r.id, fp: fingerprint(r), examiner: r.examiner || "", dateIn: r.dateIn || "", timeIn: r.timeIn || "",
          timeOut: r.timeOut || "", hours: Number(r.hours) || 0, project: r.orProjectName || r.projectName || "",
          location: r.location || "", desc: r.desc || "" })),
        profile: Object.fromEntries(PROFILE_FIELDS.filter((k) => profile[k] !== undefined).map((k) => [k, profile[k]])),
        totalHours: total, status: "pending", submittedAt: new Date().toISOString(),
      });
      // ชุดเก่าที่ยังรอตรวจและซ้อนกัน → ถอนออก
      for (const s of submissions.filter((s) => s.status === "pending" && s.ownerUid === uid
        && s.records?.some((x) => list.some((r) => r.id === x.id)))) {
        await deleteDoc(doc(db, "otSubmissions", s.id)).catch(() => {});
      }
      const msg = `${ownerName} ส่ง OT ${list.length} รายการ (${total} ชม.) ช่วง ${fmtDate(range.from)}–${fmtDate(range.to)} ให้ตรวจ`;
      await notify(notifyTargets(users, approverUids, uid)
        .map((u) => ({ toUid: u.id, toName: u.name, fromName: ownerName, title: "OT รออนุมัติ", message: msg })));
      onClose();
      uiAlert("ส่งให้หัวหน้าตรวจแล้ว\n\nเมื่ออนุมัติ ลายเซ็นหัวหน้าจะขึ้นในใบ OR ตอน Export");
    } catch (e) {
      uiAlert("ส่งไม่สำเร็จ: " + e.message);
    }
    setSending(false);
  }

  return (
    <Overlay c={c} onClose={onClose}>
      <div style={{ fontSize: 16, fontWeight: 600 }}>ส่ง OT ให้หัวหน้าตรวจ</div>
      <div style={{ fontSize: 13, color: c.text500, marginTop: 4, marginBottom: 20 }}>
        ส่งถึง {approverUids.length ? users.filter((u) => approverUids.includes(u.id)).map((u) => u.name).join(", ") || "ผู้อนุมัติ" : "Admin/Dev"} · ลายเซ็นหัวหน้าจะลงช่องผู้ตรวจสอบในใบ OR
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 16 }}>
        <div><label style={st.lbl}>ตั้งแต่วันที่</label>
          <input type="date" value={range.from} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} style={st.field}/></div>
        <div><label style={st.lbl}>ถึงวันที่</label>
          <input type="date" value={range.to} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} style={st.field}/></div>
      </div>
      <div style={{ fontSize: 13, marginBottom: 8 }}>
        <b>{list.length}</b> รายการ · รวม <b>{total}</b> ชม.
      </div>
      {list.length > 0
        ? <div style={{ maxHeight: 260, overflow: "auto", marginBottom: 16 }}>
            <RecordTable c={c} rows={list.map((r) => ({ ...r, project: r.orProjectName || r.projectName }))}/>
          </div>
        : <div style={{ fontSize: 13, color: c.text500, padding: 24, textAlign: "center", border: `1px dashed ${c.border}`,
            borderRadius: 8, marginBottom: 16 }}>ไม่มีรายการในช่วงนี้</div>}
      <label style={st.lbl}>หมายเหตุถึงหัวหน้า (ไม่บังคับ)</label>
      <input value={note} onChange={(e) => setNote(e.target.value)} style={{ ...st.field, marginBottom: 20 }}/>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <button onClick={onClose} style={st.btn}>ยกเลิก</button>
        <button onClick={send} disabled={!list.length || sending} style={{ ...st.btnPrimary, opacity: !list.length || sending ? 0.6 : 1 }}>
          {sending ? "กำลังส่ง..." : `ส่งตรวจ ${list.length} รายการ`}
        </button>
      </div>
    </Overlay>
  );
}

// ── หัวหน้า: กล่องรออนุมัติ + ประวัติ / เจ้าของ: ดูชุดที่ส่ง ──
export function ApprovalCenter({ c, mode, submissions, currentUser, profile, users, approverUids = [], onClose }) {
  const st = useStyles(c);
  const uid = currentUser?.id || currentUser?.uid;
  const [tab, setTab] = useState("pending");
  const [open, setOpen] = useState(null);
  const sorted = useMemo(() => [...submissions].sort((a, b) => (b.submittedAt || "").localeCompare(a.submittedAt || "")), [submissions]);
  const shown = mode === "approver"
    ? sorted.filter((s) => (tab === "pending" ? s.status === "pending" : s.status !== "pending"))
    : sorted;
  const cur = open && submissions.find((s) => s.id === open);

  return (
    <Overlay c={c} onClose={onClose} maxWidth={640}>
      {cur ? (
        <SubmissionDetail c={c} st={st} s={cur} mode={mode} uid={uid} profile={profile} currentUser={currentUser}
          users={users} onBack={() => setOpen(null)}/>
      ) : (
        <>
          <div style={{ display: "flex", alignItems: "center", marginBottom: 16 }}>
            <div style={{ fontSize: 16, fontWeight: 600 }}>{mode === "approver" ? "อนุมัติ OT" : "OT ที่ส่งตรวจ"}</div>
            <button onClick={onClose} style={{ ...st.btn, marginLeft: "auto", border: "none" }}>ปิด</button>
          </div>
          {mode === "approver" && (
            <div style={{ display: "inline-flex", background: c.borderSoft, borderRadius: 8, padding: 3, marginBottom: 16 }}>
              {[["pending", `รออนุมัติ (${submissions.filter((s) => s.status === "pending").length})`], ["done", "ประวัติ"]].map(([k, t]) => (
                <button key={k} onClick={() => setTab(k)} style={{ border: "none", borderRadius: 6, height: 30, padding: "0 12px",
                  fontSize: 13, fontFamily: "inherit", cursor: "pointer", fontWeight: 500,
                  background: tab === k ? c.card : "transparent", color: tab === k ? c.text900 : c.text500,
                  boxShadow: tab === k ? "0 1px 2px rgba(0,0,0,.08)" : "none" }}>{t}</button>
              ))}
            </div>
          )}
          {mode === "approver" && APPROVER_ROLES.includes(currentUser?.role) && (
            <ApproverSettings c={c} st={st} users={users} approverUids={approverUids}/>
          )}
          {shown.length === 0 ? (
            <div style={{ fontSize: 13, color: c.text500, padding: 32, textAlign: "center", border: `1px dashed ${c.border}`, borderRadius: 8 }}>
              {mode === "approver" && tab === "pending" ? "ไม่มี OT รออนุมัติ" : "ยังไม่มีรายการ"}
            </div>
          ) : (
            <div style={{ ...st.card, overflow: "hidden" }}>
              {shown.map((s, i) => (
                <button key={s.id} onClick={() => setOpen(s.id)} style={{ display: "flex", width: "100%", textAlign: "left", gap: 12,
                  alignItems: "center", padding: "12px 14px", background: "transparent", border: "none",
                  borderTop: i ? `1px solid ${c.border}` : "none", cursor: "pointer", fontFamily: "inherit", color: c.text900 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 600 }}>{mode === "approver" ? s.ownerName : `${fmtDate(s.from)} – ${fmtDate(s.to)}`}</div>
                    <div style={{ fontSize: 12, color: c.text500, marginTop: 2 }}>
                      {mode === "approver" && `${fmtDate(s.from)} – ${fmtDate(s.to)} · `}
                      {s.records?.length || 0} รายการ · {s.totalHours} ชม. · ส่ง {fmtTs(s.submittedAt)}
                    </div>
                  </div>
                  <StatusBadge c={c} status={s.status}/>
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </Overlay>
  );
}

// admin/dev กำหนดว่าใครเป็นผู้อนุมัติ OT (หัวหน้า) — ไม่จำเป็นต้องเป็น admin
function ApproverSettings({ c, st, users, approverUids }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const names = users.filter((u) => approverUids.includes(u.id)).map((u) => u.name);
  async function toggle(u) {
    const next = approverUids.includes(u.id) ? approverUids.filter((x) => x !== u.id) : [...approverUids, u.id];
    setBusy(true);
    try { await setDoc(doc(db, "settings", "otApproval"), { approverUids: next, updatedAt: new Date().toISOString() }, { merge: true }); }
    catch (e) { uiAlert("บันทึกไม่สำเร็จ: " + e.message); }
    setBusy(false);
  }
  return (
    <div style={{ fontSize: 13, background: c.borderSoft, borderRadius: 8, padding: "10px 12px", marginBottom: 16 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ color: c.text500 }}>ผู้อนุมัติ:</span>
        <b style={{ flex: 1, minWidth: 0 }}>{names.length ? names.join(", ") : "Admin/Dev ทุกคน"}</b>
        <button onClick={() => setOpen((v) => !v)} style={{ ...st.btn, height: 28, fontSize: 12 }}>{open ? "เสร็จ" : "ตั้งค่า"}</button>
      </div>
      {open && (
        <div style={{ marginTop: 10, maxHeight: 220, overflow: "auto", display: "grid", gap: 4 }}>
          {users.filter((u) => !["pending", "disabled"].includes(u.role)).sort((a, b) => (a.name || "").localeCompare(b.name || "")).map((u) => (
            <label key={u.id} style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", opacity: busy ? 0.6 : 1 }}>
              <input type="checkbox" checked={approverUids.includes(u.id)} disabled={busy} onChange={() => toggle(u)}/>
              {u.name} <span style={{ color: c.text400, fontSize: 12 }}>{u.role}</span>
            </label>
          ))}
          <div style={{ fontSize: 12, color: c.text500, marginTop: 4 }}>
            คนที่เลือกอนุมัติได้แม้ไม่ใช่ Admin และจะได้แจ้งเตือนแทน Admin/Dev — Admin/Dev ยังอนุมัติได้เหมือนเดิม
          </div>
        </div>
      )}
    </div>
  );
}

function SubmissionDetail({ c, st, s, mode, uid, profile, currentUser, users, onBack }) {
  const sigs = (profile.signatures || []).map(sigSrc).filter(Boolean);
  const enoughSigs = sigs.length >= MIN_APPROVER_SIGS;
  const [busy, setBusy] = useState(false);
  const self = s.ownerUid === uid;
  const [doc_, setDoc_] = useState(null);

  // เอกสารตัวอย่าง: ใช้ข้อมูลที่ส่งมา + ลายเซ็นหัวหน้า (อนุมัติแล้ว = ลายเซ็นที่ใช้อนุมัติ, รออนุมัติ = ลายเซ็นของผู้ที่กำลังดู)
  function openDoc(kind) {
    if (!s.profile) { uiAlert("ชุดนี้ส่งก่อนมีระบบดูเอกสาร\n\nให้เจ้าของกดส่งใหม่อีกครั้ง"); return; }
    const recs = (s.records || []).map(({ fp, project, ...r }) => r);
    if (kind === "or") {
      const approverName = s.status === "approved" ? s.decidedByName : (canDecide ? profile.nameTH?.trim() || currentUser?.name || "" : "");
      const signs = s.status === "approved" ? (s.signatures?.length ? s.signatures : [s.signature].filter(Boolean)) : (canDecide ? sigs : []);
      const ok = signs.length && approverName;
      setDoc_({ kind, filename: `OR_${s.ownerName}_${s.from}.docx`, request: {
        preview: true, profile: s.profile,
        approvals: ok ? [{ signatures: signs, name: approverName }] : [],
        records: recs.map((r) => (ok && examinerMatches(r.examiner, approverName) ? { ...r, approvalIdx: 0 } : r)),
      } });
    } else {
      const m = parseInt(s.to.slice(5, 7)) - 1;
      setDoc_({ kind, filename: `OT_${s.ownerName}_${s.to.slice(0, 7)}.xlsx`, request: {
        profile: { ...s.profile, periodStart: s.from, periodEnd: s.to, periodMonth: MONTH_TH[m] },
        records: recs, periodMonth: s.to.slice(0, 7),
      } });
    }
  }
  const canDecide = mode === "approver" && s.status === "pending" && !self;
  const [fixIds, setFixIds] = useState([]);
  const [fixNotes, setFixNotes] = useState({});
  const [fixMarks, setFixMarks] = useState([]);
  // วงบนใบ OR → รายการนั้นถูกติ๊ก "ต้องแก้" ด้วย
  const changeMarks = (ms) => {
    setFixMarks(ms);
    setFixIds((ids) => [...new Set([...ids, ...ms.map((m) => m.recordId)])]);
  };
  const toggleFix = (id) => setFixIds((a) => (a.includes(id) ? a.filter((x) => x !== id) : [...a, id]));

  async function decide(status) {
    let comment = "";
    if (status === "rejected") {
      const n = fixIds.length;
      const t = await uiPrompt(`${fixMarks.length ? `วงในใบ OR ${fixMarks.length} จุด\n` : ""}` + `ส่งกลับให้แก้\n\n${n ? `ไฮไลต์ ${n} รายการที่ติ๊กไว้ให้เจ้าของเห็น\n\n` : ""}ข้อความถึงเจ้าของ (ภาพรวม${n ? " — ไม่บังคับ" : ""})`);
      if (t === null) return;
      comment = t.trim();
      if (!n && !comment) { uiAlert("ติ๊กรายการที่ต้องแก้ หรือพิมพ์ว่าต้องแก้อะไร อย่างน้อยหนึ่งอย่าง"); return; }
    } else if (!enoughSigs) {
      uiAlert(`ต้องมีลายเซ็นอย่างน้อย ${MIN_APPROVER_SIGS} แบบ (ตอนนี้มี ${sigs.length})\n\nอัปโหลดเพิ่มได้ที่ โปรไฟล์ → ข้อมูล OT — ระบบจะสลับลายเซ็นในแต่ละหน้าของใบ OR`);
      return;
    }
    setBusy(true);
    try {
      const name = profile.nameTH?.trim() || currentUser?.name || "";
      const base = {
        status, comment, decidedAt: new Date().toISOString(), decidedByUid: uid, decidedByName: name,
        ...(status === "approved" ? { signature: sigs[0], signatures: sigs.slice(0, 6) } : { signature: "", signatures: [] }),
      };
      // โน้ตรายรายการ: ที่พิมพ์ในรายการ ถ้าไม่มีใช้โน้ตจากกรอบที่วงในใบ OR
      const notes = Object.fromEntries(fixIds.map((id) => [id, (fixNotes[id] || "").trim()
        || fixMarks.filter((m) => m.recordId === id && m.note).map((m) => m.note).join(" / ")]).filter(([, v]) => v));
      const fix = status === "rejected" && fixIds.length ? { fixIds, fixNotes: notes, ...(fixMarks.length ? { fixMarks } : {}) } : {};
      try {
        await updateDoc(doc(db, "otSubmissions", s.id), { ...base, ...fix });
      } catch (e) {
        // rules ยังไม่อนุญาตฟิลด์ใหม่ → ส่งกลับแบบไม่ไฮไลต์ แล้วแจ้ง
        if (!fix.fixIds || !/permission/i.test(e.message)) throw e;
        await updateDoc(doc(db, "otSubmissions", s.id), base);
        uiAlert("ส่งกลับแก้แล้ว แต่ไฮไลต์รายการไม่ได้ — ต้องอัปเดต Firestore rules (otSubmissions: fixIds, fixNotes) ก่อน");
      }
      const owner = users.find((u) => u.id === s.ownerUid);
      const msg = status === "approved"
        ? `${name} อนุมัติ OT ช่วง ${fmtDate(s.from)}–${fmtDate(s.to)} แล้ว — Export ใบ OR ได้เลย`
        : `${name} ส่ง OT ช่วง ${fmtDate(s.from)}–${fmtDate(s.to)} กลับให้แก้${fixIds.length ? ` ${fixIds.length} รายการ` : ""}${comment ? `: ${comment}` : ""}`;
      await notify([{ toUid: s.ownerUid, toName: owner?.name || s.ownerName, fromName: name,
        title: status === "approved" ? "OT อนุมัติแล้ว" : "OT ส่งกลับให้แก้", message: msg }]);
      onBack();
    } catch (e) {
      uiAlert("บันทึกไม่สำเร็จ: " + e.message);
    }
    setBusy(false);
  }

  async function withdraw() {
    if (!(await uiConfirm(`ยกเลิกการส่งชุดนี้?\n\n${s.status === "approved" ? "ลายเซ็นหัวหน้าจะหายจากใบ OR ของรายการในชุดนี้" : "หัวหน้าจะไม่เห็นชุดนี้อีก"}`))) return;
    await deleteDoc(doc(db, "otSubmissions", s.id)).catch((e) => uiAlert("ยกเลิกไม่สำเร็จ: " + e.message));
    onBack();
  }

  return (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 16 }}>
        <button onClick={onBack} style={{ ...st.btn, border: "none", padding: "0 8px" }}>← กลับ</button>
        <div style={{ fontSize: 16, fontWeight: 600 }}>{s.ownerName}</div>
        <span style={{ marginLeft: "auto" }}><StatusBadge c={c} status={s.status}/></span>
      </div>
      <div style={{ fontSize: 13, color: c.text500, marginBottom: 12, lineHeight: 1.6 }}>
        ช่วง {fmtDate(s.from)} – {fmtDate(s.to)} · {s.records?.length || 0} รายการ · รวม <b style={{ color: c.text900 }}>{s.totalHours} ชม.</b><br/>
        ส่งเมื่อ {fmtTs(s.submittedAt)}
        {s.decidedAt && <> · {s.status === "approved" ? "อนุมัติ" : "ส่งกลับแก้"}โดย {s.decidedByName} {fmtTs(s.decidedAt)}</>}
      </div>
      {s.note && <div style={{ fontSize: 13, background: c.borderSoft, borderRadius: 8, padding: "8px 12px", marginBottom: 12 }}>หมายเหตุ: {s.note}</div>}
      {s.status === "rejected" && (s.comment || s.fixIds?.length > 0) && (
        <div style={{ fontSize: 13, background: `${c.danger}14`, color: c.danger, borderRadius: 8, padding: "8px 12px", marginBottom: 12, lineHeight: 1.5 }}>
          {s.comment ? <>สิ่งที่ต้องแก้: {s.comment}</> : null}
          {s.fixIds?.length > 0 && <div>{s.comment ? "" : "สิ่งที่ต้องแก้: "}ไฮไลต์ {s.fixIds.length} รายการด้านล่าง — แก้แล้วกด "ส่งหัวหน้าตรวจ" ใหม่</div>}
        </div>
      )}
      <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
        <button onClick={() => openDoc("or")} style={st.btn}>ดูใบ OR</button>
        <button onClick={() => openDoc("cover")} style={st.btn}>ดูหน้าปก</button>
        {canDecide && <span style={{ fontSize: 12, color: c.text500, alignSelf: "center" }}>ใบ OR แสดงลายเซ็นของคุณให้ดูก่อนอนุมัติ · กด "วงจุดที่ต้องแก้" ในใบ OR เพื่อวงตรงที่ผิด{fixMarks.length ? ` (วงแล้ว ${fixMarks.length} จุด)` : ""}</span>}
        {s.status === "rejected" && s.fixMarks?.length > 0 && <span style={{ fontSize: 12, color: c.danger, alignSelf: "center", fontWeight: 600 }}>หัวหน้าวงจุดที่ต้องแก้ในใบ OR {s.fixMarks.length} จุด — กด "ดูใบ OR"</span>}
      </div>
      {doc_ && (
        <Suspense fallback={null}>
          <OTDocPreview c={c} kind={doc_.kind} request={doc_.request} filename={doc_.filename} onClose={() => setDoc_(null)}
            marks={canDecide ? fixMarks : s.status === "rejected" ? s.fixMarks || [] : undefined}
            onMarksChange={canDecide ? changeMarks : undefined}/>
        </Suspense>
      )}
      {canDecide && <div style={{ fontSize: 12, color: c.text500, marginBottom: 6 }}>ติ๊กรายการที่ต้องแก้ แล้วกด "ส่งกลับแก้" — รายการที่ติ๊กจะถูกไฮไลต์ให้เจ้าของเห็น{fixIds.length ? ` (เลือก ${fixIds.length})` : ""}</div>}
      <div style={{ maxHeight: 360, overflow: "auto", marginBottom: 8 }}>
        <RecordTable c={c} rows={s.records || []}
          pick={canDecide ? { ids: fixIds, notes: fixNotes, toggle: toggleFix, setNote: (id, v) => setFixNotes((m) => ({ ...m, [id]: v })) } : null}
          flagged={s.status === "rejected" ? { ids: s.fixIds || [], notes: s.fixNotes || {} } : null}/>
      </div>
      {(() => {
        const who = s.status === "pending" ? (profile.nameTH?.trim() || currentUser?.name || "") : s.decidedByName;
        if (s.status === "rejected" || (s.status === "pending" && !canDecide)) return null;
        const n = (s.records || []).filter((r) => examinerMatches(r.examiner, who)).length;
        return (
          <div style={{ fontSize: 12, color: n ? c.text500 : c.warn, marginBottom: 16, lineHeight: 1.5 }}>
            ลายเซ็นจะขึ้นในใบ OR เฉพาะรายการที่ผู้ตรวจสอบเป็นชื่อ {who || "-"}: {n}/{s.records?.length || 0} รายการ
            {!n && " — ตรวจว่าชื่อไทยในโปรไฟล์ OT ของผู้อนุมัติตรงกับชื่อผู้ตรวจสอบในรายการ"}
          </div>
        );
      })()}

      {s.status === "approved" && s.signature && (
        <div style={{ fontSize: 12, color: c.text500, marginBottom: 16 }}>
          ลายเซ็นที่ใช้ (สลับกันแต่ละหน้า)
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 6 }}>
            {(s.signatures?.length ? s.signatures : [s.signature]).map((src, i) => (
              <div key={i} style={{ background: "#fff", border: `1px solid ${c.border}`, borderRadius: 8, padding: 6 }}>
                <img src={src} alt={`ลายเซ็น ${i + 1}`} style={{ height: 36, display: "block" }}/>
              </div>
            ))}
          </div>
        </div>
      )}

      {canDecide && (
        <>
          <label style={st.lbl}>ลายเซ็นของคุณ — ใบ OR จะสลับใช้ทีละแบบในแต่ละหน้า</label>
          {sigs.length > 0 && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
              {sigs.slice(0, 6).map((src, i) => (
                <div key={i} style={{ background: "#fff", borderRadius: 8, padding: 6, border: `1px solid ${c.border}` }}>
                  <img src={src} alt={`ลายเซ็น ${i + 1}`} style={{ height: 40, display: "block" }}/>
                </div>
              ))}
            </div>
          )}
          <div style={{ fontSize: 13, color: enoughSigs ? c.text500 : c.warn, marginBottom: 20 }}>
            {enoughSigs ? `${sigs.length} แบบ` : `ต้องมีลายเซ็นอย่างน้อย ${MIN_APPROVER_SIGS} แบบ (ตอนนี้มี ${sigs.length}) — อัปโหลดเพิ่มได้ที่ โปรไฟล์ → ข้อมูล OT`}
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <button onClick={() => decide("rejected")} disabled={busy} style={st.btnDanger}>ส่งกลับแก้{fixIds.length ? ` (${fixIds.length})` : ""}</button>
            <button onClick={() => decide("approved")} disabled={busy || !enoughSigs}
              style={{ ...st.btnPrimary, opacity: busy || !enoughSigs ? 0.6 : 1 }}>{busy ? "กำลังบันทึก..." : "อนุมัติและเซ็น"}</button>
          </div>
        </>
      )}
      {mode === "approver" && s.status === "pending" && self && (
        <div style={{ fontSize: 13, color: c.text500 }}>ชุดนี้เป็น OT ของคุณเอง — ให้ Admin/Dev คนอื่นอนุมัติ</div>
      )}
      {self && (
        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: canDecide ? 12 : 0 }}>
          <button onClick={withdraw} style={st.btnDanger}>ยกเลิกการส่ง</button>
        </div>
      )}
    </>
  );
}
