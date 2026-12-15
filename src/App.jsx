import Icon from "./components/Icon.jsx";
import { matchProject } from "./projectMatch.js";
import { FullLoader } from "./UI.jsx";
import { uiConfirm } from "./components/Dialogs.jsx";
import { useState, useEffect, lazy, Suspense } from "react";
import { ThemeContext, THEMES } from "./theme.js";
import { db, auth, registerPushSubscription } from "./firebase";
import { doc, setDoc, deleteDoc, writeBatch, collection, addDoc, onSnapshot } from "firebase/firestore";
import { today, addDays, fmtDate, daysLeft, emptyCase, COLOR_OPTS, STATUS_OPTS, IS, mapsUrl } from "./utils.js";
import { WarrantyPill, LeasePill, StatusPill, Modal, Field, PrimaryBtn, GhostBtn, statusColor } from "./UI.jsx";
import CaseCard from "./CaseCard.jsx";
import HandoverModal from "./HandoverModal.jsx";
import UpdateLogModal from "./UpdateLogModal.jsx";
import { useFirestore } from "./hooks/useFirestore.js";

// โหลดเมื่อเปิดหน้านั้นจริง — ลดขนาดไฟล์ที่ต้องดาวน์โหลดตอนเข้าแอปครั้งแรก
const LeavePage = lazy(() => import("./LeavePage.jsx"));
const AdminUsers = lazy(() => import("./AdminUsers.jsx"));
const Dashboard = lazy(() => import("./Dashboard.jsx"));
const ShiftCalendar = lazy(() => import("./ShiftCalendar.jsx"));
const OnsitePage = lazy(() => import("./OnsitePage.jsx"));
const OTPage = lazy(() => import("./OTPage.jsx"));
const RobotStatsPage = lazy(() => import("./RobotStatsPage.jsx"));
const RobotIssuesPage = lazy(() => import("./RobotIssuesPage.jsx"));
const AssistantPage = lazy(() => import("./AssistantPage.jsx"));
const CaseLogPage = lazy(() => import("./CaseLogPage.jsx"));
const KnowledgeHub = lazy(() => import("./KnowledgeHub.jsx"));
const DevicesPage = lazy(() => import("./DevicesPage.jsx"));
const RequisitionPage = lazy(() => import("./RequisitionPage.jsx"));
const BrokenPartsPage = lazy(() => import("./BrokenPartsPage.jsx"));
const SmartPolePage = lazy(() => import("./SmartPolePage.jsx"));
const DeviceReportPage = lazy(() => import("./DeviceReportPage.jsx"));
const CaseToKnowledge = lazy(() => import("./components/CaseToKnowledge.jsx"));
const ProfilePage = lazy(() => import("./ProfilePage.jsx"));
const TaskBoard = lazy(() => import("./TaskBoard.jsx"));
import CaseModal from "./components/CaseModal.jsx";
import ProjectModal from "./components/ProjectModal.jsx";
import DetailModal from "./components/DetailModal.jsx";
import Drawer from "./Drawer.jsx";
import ImportModal from "./ImportModal.jsx";
import NavBar from "./NavBar.jsx";

export default function App({ currentUser, onSignOut }) {
  const { projects, cases, users, notifications, deletedCases, shifts, shiftTypes, userSchedules, shiftMembers, onsiteRecords, tasks, loading, refreshProjects, refreshShifts, refreshSchedules, refreshShiftTypes, refreshShiftMembers } = useFirestore();

  const isAdminOrDev = ["admin","dev"].includes(currentUser?.role);

  const [view,setView]             = useState("overview");
  const [filterStat,setFilterStat] = useState("all");
  const [dateFrom,setDateFrom]     = useState("");
  const [dateTo,setDateTo]         = useState("");
  const [filterTech,setFilterTech] = useState("all");
  const [search,setSearch]         = useState("");
  const [menuOpen,setMenuOpen]     = useState(false);
  const isMobile = window.innerWidth < 640;
  const [adminPage,setAdminPage]   = useState(false);
  const [dashboardPage,setDashboardPage] = useState(false);
  const [shiftPage,setShiftPage] = useState(false);
  const [onsitePage,setOnsitePage] = useState(false);
  const [taskPage,setTaskPage]     = useState(false);
  const [knowledgePage,setKnowledgePage] = useState(false);
  const [otPage,setOtPage]         = useState(false);
  const [robotStatsPage,setRobotStatsPage] = useState(false);
  const [robotIssuesPage,setRobotIssuesPage] = useState(false);
  const [devicesPage,setDevicesPage] = useState(false);
  const [requisitionPage,setRequisitionPage] = useState(false);
  const [brokenPartsPage,setBrokenPartsPage] = useState(false);
  const [smartPolePage,setSmartPolePage] = useState(false);
  const [deviceReportPage,setDeviceReportPage] = useState(false);
  // ผู้ช่วย AI เป็นแผงด้านซ้าย ไม่ใช่หน้าแยก — mount ครั้งแรกที่เปิด แล้วค้างไว้ให้แชทไม่หาย
  const [assistantOpen,setAssistantOpen] = useState(false);
  const [assistantMounted,setAssistantMounted] = useState(false);
  const [assistantHasChat,setAssistantHasChat] = useState(false); // มีแชทค้างอยู่ → แผงแสดงแถบพับเองแทนปุ่ม 🤖
  const openAssistant = () => { setAssistantMounted(true); setAssistantOpen(true); };
  const [caseLogPage,setCaseLogPage] = useState(false);
  const [profilePage,setProfilePage] = useState(false);
  const [globalSearch, setGlobalSearch] = useState(false);
  const [globalQ, setGlobalQ]           = useState("");
  const [leavePage,setLeavePage]   = useState(false);
  const [onlineUsers,setOnlineUsers] = useState([]);
  // โหมดมืด: จำไว้ในเครื่อง (กด F5 แล้วไม่เด้งกลับเป็นโหมดสว่าง)
  const [darkMode,setDarkMode] = useState(()=>{ try { return localStorage.getItem("sl-dark")==="1"; } catch { return false; } });
  useEffect(()=>{
    try { localStorage.setItem("sl-dark", darkMode ? "1" : "0"); } catch {}
    document.documentElement.style.colorScheme = darkMode ? "dark" : "light";
    document.body.style.background = darkMode ? THEMES.dark.bg : THEMES.light.bg;
    // ตัวแปร CSS ให้หน้าที่ใช้สีแบบเขียนตรง (เช่น ฟอร์ม OT) เปลี่ยนตามโหมดมืด/สว่างได้
    const t = darkMode ? THEMES.dark : THEMES.light, r = document.documentElement.style;
    r.setProperty("--c-bg", t.bg); r.setProperty("--c-card", t.card); r.setProperty("--c-border", t.border);
    r.setProperty("--c-soft", t.borderSoft); r.setProperty("--c-text900", t.text900);
    r.setProperty("--c-text500", t.text500); r.setProperty("--c-text400", t.text400);
  },[darkMode]);
  const themeC = THEMES[darkMode ? "dark" : "light"];

  // ── จำหน้าที่เปิดอยู่ไว้ใน URL (#devices, #tasks, #view=<โครงการ>) → กดรีเฟรชแล้วอยู่หน้าเดิม ──
  // ลำดับต้องตรงกับลำดับ if(...) return ด้านล่าง (หน้าแรกที่เปิดอยู่คือหน้าที่แสดง)
  const PAGE_HASH = [
    ["admin", adminPage, setAdminPage], ["leave", leavePage, setLeavePage], ["profile", profilePage, setProfilePage],
    ["ot", otPage, setOtPage], ["tasks", taskPage, setTaskPage], ["onsite", onsitePage, setOnsitePage],
    ["shift", shiftPage, setShiftPage], ["knowledge", knowledgePage, setKnowledgePage],
    ["robot-stats", robotStatsPage, setRobotStatsPage], ["case-log", caseLogPage, setCaseLogPage],
    ["robot-issues", robotIssuesPage, setRobotIssuesPage], ["devices", devicesPage, setDevicesPage], ["requisition", requisitionPage, setRequisitionPage], ["broken-parts", brokenPartsPage, setBrokenPartsPage], ["smartpole", smartPolePage, setSmartPolePage], ["status-report", deviceReportPage, setDeviceReportPage],
    ["dashboard", dashboardPage, setDashboardPage],
  ];
  useEffect(() => {
    const h = decodeURIComponent(window.location.hash.slice(1));
    const page = PAGE_HASH.find(([k]) => k === h);
    if (page) page[2](true);
    else if (h.startsWith("view=") && h.length > 5) setView(h.slice(5));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const open = PAGE_HASH.find(([, on]) => on);
    const h = open ? open[0] : view !== "overview" ? `view=${encodeURIComponent(view)}` : "";
    const url = window.location.pathname + window.location.search + (h ? `#${h}` : "");
    if (url !== window.location.pathname + window.location.search + window.location.hash) window.history.replaceState(null, "", url);
  }, [...PAGE_HASH.map(([, on]) => on), view]); // eslint-disable-line react-hooks/exhaustive-deps
  // โครงการที่จำไว้ถูกลบไปแล้ว → กลับหน้าภาพรวม
  useEffect(() => {
    if (!loading && view !== "overview" && projects.length && !projects.some((p) => p.id === view)) setView("overview");
  }, [loading, projects, view]);
  const PageLoader = () => <FullLoader bg={themeC.bg}/>;

  // ตั้งสีให้ input/select/textarea ทั้งแอป (utils.js IS() อ่านตัวแปรพวกนี้)
  // และบอกเบราว์เซอร์ว่าหน้านี้โหมดไหน — คุมป๊อปอัป <select>, ปฏิทิน date picker, scrollbar
  useEffect(() => {
    const r = document.documentElement;
    r.style.setProperty("--input-bg", darkMode ? "#09090b" : "#fff");
    r.style.setProperty("--input-text", themeC.text900);
    r.style.setProperty("--input-border", themeC.border);
    r.style.colorScheme = darkMode ? "dark" : "light";
  }, [darkMode, themeC]);

  const [showOnlineUsers,setShowOnlineUsers] = useState(false);
  const [notifOpen,setNotifOpen]   = useState(false);
  const [lastSeen,setLastSeen]     = useState(()=>localStorage.getItem("notif-seen")||"");

  const [caseModal,setCaseModal]       = useState(false);
  const [editCase,setEditCase]         = useState(null);
  const [detailCase,setDetailCase]     = useState(null);
  const [delCase,setDelCase]           = useState(null);
  const [handoverCase,setHandoverCase] = useState(null);
  const [updateCase,setUpdateCase]     = useState(null);
  const [kbCase,setKbCase]             = useState(null); // เคสที่เพิ่งปิด → ชวนบันทึกลง Knowledge Hub
  const [projModal,setProjModal]       = useState(false);
  const [importModal,setImportModal]   = useState(false);
  const [importRows,setImportRows]     = useState([]);
  const [importCaseModal,setImportCaseModal] = useState(false);
  const [importCaseRows,setImportCaseRows]   = useState([]);
  const [importCaseSel,setImportCaseSel]     = useState({});
  const [importSelected,setImportSelected] = useState({});
  const [editProjId,setEditProjId]     = useState(null);
  const [delProj,setDelProj]           = useState(null);
  const [caseForm,setCaseForm]         = useState(emptyCase);
  const [newProjCode,setNewProjCode]   = useState("");
  const [newProjName,setNewProjName]   = useState("");
  const [newProjColor,setNewProjColor] = useState(COLOR_OPTS[0]);
  const [newProjWarranty,setNewProjWarranty] = useState("");
  const [newProjLease,setNewProjLease]       = useState("");
  const [newProjHirePurchase,setNewProjHirePurchase] = useState("");
  const [newProjCustomer,setNewProjCustomer]         = useState("");
  const [newProjContact,setNewProjContact]           = useState({}); // { contactName, contactPhone, location }
  const [newProjContractType,setNewProjContractType] = useState("");
  const [newProjContractStart,setNewProjContractStart] = useState("");
  const [newProjProjectStatus,setNewProjProjectStatus] = useState("");
  const [newProjSites,setNewProjSites]       = useState([]);

  const [toast,setToast]   = useState(null);
  const [saving,setSaving] = useState(false);
  const [page,setPage] = useState(1);
  const PAGE_SIZE = 20;

  // Reset pagination เมื่อ filter เปลี่ยน
  useEffect(()=>{ setPage(1); },[view,filterStat,filterTech,search,dateFrom,dateTo]);

  // ส่งสัญญาณ "ยังออนไลน์อยู่" ทุก 30 วิ ตราบใดที่เปิดแอปอยู่
  useEffect(()=>{
    if(!currentUser?.id) return;
    const beat = () => {
      setDoc(doc(db,"presence",currentUser.id), {
        name: currentUser.name||"", role: currentUser.role||"",
        lastSeen: new Date().toISOString(),
      }, { merge:true }).catch((e)=>{
        // อย่ากลืน error เงียบๆ — ถ้า Security Rules บล็อก presence จะไม่มีใครรู้เลย
        console.error("presence heartbeat failed:", e?.code || e);
      });
    };
    beat();
    const interval = setInterval(beat, 30000);
    return ()=>clearInterval(interval);
  },[currentUser?.id]);

  // เฉพาะ dev เท่านั้นที่ subscribe รายชื่อคนออนไลน์ (คนอื่นไม่ต้องยิง request นี้)
  useEffect(()=>{
    if(currentUser?.role!=="dev") return;
    const unsub = onSnapshot(collection(db,"presence"), { includeMetadataChanges:false }, (snap)=>{
      const now = Date.now();
      const list = [];
      snap.forEach((d)=>{
        const data = d.data();
        const last = new Date(data.lastSeen).getTime();
        if(now - last < 2*60*1000) list.push({ id:d.id, name:data.name, role:data.role, lastSeen:data.lastSeen });
      });
      list.sort((a,b)=> new Date(b.lastSeen)-new Date(a.lastSeen));
      setOnlineUsers(list);
    }, (e)=>{
      console.error("presence subscribe failed:", e?.code || e);
    });
    return ()=>unsub();
  },[currentUser?.role]);

  // Re-register push subscription เมื่อ user กลับมาเปิดแอป (แก้ปัญหา iOS/Android kill subscription)
  useEffect(()=>{
    if(!currentUser) return;
    const onVisible = ()=>{
      if(document.visibilityState==="visible") registerFcm(false);
    };
    document.addEventListener("visibilitychange", onVisible);
    return ()=>document.removeEventListener("visibilitychange", onVisible);
  },[currentUser]);

  // Close notif on outside click
  useEffect(()=>{
    if(!notifOpen) return;
    const handler = ()=>setNotifOpen(false);
    document.addEventListener("click", handler);
    return ()=>document.removeEventListener("click", handler);
  },[notifOpen]);

  // FCM Push
  async function registerFcm(notify=false){
    try{
      const uid = auth.currentUser?.uid;
      if(!uid || !("Notification" in window)) return;
      if(Notification.permission==="default"){
        const perm = await Notification.requestPermission();
        if(perm!=="granted") return;
      } else if(Notification.permission!=="granted") return;
      const reg = await navigator.serviceWorker.ready;
      const ok = await registerPushSubscription(reg, uid, currentUser?.name||"");
      if(!ok) return;
      if(notify) showToast("เปิดการแจ้งเตือนแล้ว","success");
    }catch(e){ console.error("registerFcm error:", e); }
  }
  useEffect(()=>{
    if(!currentUser) return;
    if(!("Notification" in window) || !("serviceWorker" in navigator)) return;
    if(Notification.permission==="granted"){ registerFcm(false); return; }
    if(Notification.permission==="default"){
      const h=()=>{ document.removeEventListener("click",h); registerFcm(true); };
      document.addEventListener("click",h,{ once:true });
      return ()=>document.removeEventListener("click",h);
    }
  },[currentUser]);

  // Toast
  useEffect(()=>{
    if(!toast) return;
    const t=setTimeout(()=>setToast(null), toast.type==="error"?4500:2500);
    return ()=>clearTimeout(t);
  },[toast]);
  function showToast(msg, type="error"){ setToast({ msg, type }); }

  async function commitWrite(promise, successMsg) {
    let timer;
    const settled = promise.then(()=>"ok", (e)=>{ console.error("write error:", e); return "err"; });
    const timeout = new Promise(res=>{ timer=setTimeout(()=>res("queued"), 4000); });
    const r = await Promise.race([settled, timeout]);
    clearTimeout(timer);
    if(r==="ok"){ showToast(successMsg, "success"); return true; }
    if(r==="err"){ showToast("ทำรายการไม่สำเร็จ ตรวจสอบแล้วลองใหม่"); return false; }
    showToast("บันทึกในเครื่องแล้ว จะ sync อัตโนมัติเมื่อต่อเน็ต", "success");
    settled.then(res=>{ if(res==="err") showToast("บางรายการ sync ไม่สำเร็จ ลองเปิดแอปใหม่"); });
    return true;
  }

  const activeProj = projects.find(p=>p.id===view)||null;
  // ── Export Excel ──
  async function exportToExcel() {
    const STATUS_LABEL = { open:"เปิด", done:"ปิด", hold:"รอดำเนินการ", pending:"รอ" };
    const rows = visibleCases.map(c => {
      const proj = projects.find(p=>p.id===c.projectId);
      return {
        "เลขเคส/ID":   c.caseNo||c.id,
        "ชื่อเรื่อง":   c.title||"",
        "ลูกค้า/Site": c.site||"",
        "Project":     proj?.name||"",
        "ประเภท":      c.type||"",
        "สถานะ":       STATUS_LABEL[c.status]||c.status||"",
        "ผู้ดำเนินการ": (c.techs?.length?c.techs.join(", "):c.tech)||"",
        "วันที่เปิด":   c.date||"",
        "วันที่อัปเดต": c.updatedAt?c.updatedAt.slice(0,10):"",
        "หมายเหตุ":    c.note||"",
      };
    });
    const XLSX = await import("xlsx");
    const ws = XLSX.utils.json_to_sheet(rows);
    const colWidths = [14,30,20,16,14,14,20,12,12,30];
    ws["!cols"] = colWidths.map(w=>({wch:w}));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "เคส");
    const now = new Date();
    const fname = `ServiceLog_${now.getFullYear()}${String(now.getMonth()+1).padStart(2,"0")}${String(now.getDate()).padStart(2,"0")}.xlsx`;
    XLSX.writeFile(wb, fname);
  }

  // วันที่เหลือน้อยที่สุดของประกัน/สัญญาเช่า/เช่าซื้อ (ยังไม่หมด) — ใช้ร่วมกันทั้งแถบแจ้งเตือน ตัวกรอง และตัวนับ
  const soonestEnd = (c) => Math.min(...[daysLeft(c.warrantyEnd), daysLeft(c.leaseEnd), daysLeft(c.hirePurchaseEnd)].filter(x=>x!==null&&x>=0).concat([9999]));
  const visibleCases = cases.filter(c=>{
    if(view!=="overview"&&c.projectId!==view) return false;
    if(filterStat==="__exp"){
      if(soonestEnd(c)>90) return false;
    } else if(filterStat!=="all"&&c.status!==filterStat) return false;
    if(dateFrom && c.date && c.date < dateFrom) return false;
    if(dateTo   && c.date && c.date > dateTo)   return false;
    if(filterTech!=="all" && c.tech!==filterTech) return false;
    const q=search.toLowerCase();
    const proj = projects.find(p=>p.id===c.projectId);
    return !q||[c.title,c.type,c.tech,c.site,c.note,proj?.name].some(x=>x?.toLowerCase().includes(q));
  }).sort((a,b)=>{
    if(filterStat==="__exp"){
      return soonestEnd(a) - soonestEnd(b);
    }
    const ta = b.activityAt||b.updatedAt||b.id;
    const tb = a.activityAt||a.updatedAt||a.id;
    return ta.localeCompare(tb);
  });
  const totalPages = Math.max(1, Math.ceil(visibleCases.length / PAGE_SIZE));
  const pagedCases = visibleCases.slice((page-1)*PAGE_SIZE, page*PAGE_SIZE);

  // ── Case actions ──
  function openAddCase(){
    const pid=view!=="overview"?view:(projects[0]?.id||"");
    setCaseForm({...emptyCase,date:today(),projectId:pid,tech:currentUser?.name||"",techs:[currentUser?.name||""]});
    setEditCase(null); setCaseModal(true);
  }
  function openEditCase(c){
    const techs = c.techs?.length ? c.techs : (c.tech ? [c.tech] : []);
    setCaseForm({...c, techs}); setEditCase(c.id); setCaseModal(true);
  }
  async function submitCase(){
    if(!caseForm.title||!caseForm.projectId) return;
    if(saving) return;
    setSaving(true);
    const proj = projects.find(p=>p.id===caseForm.projectId);
    const { siteOther, ...rest } = caseForm;
    const techs = caseForm.techs?.length ? caseForm.techs : (caseForm.tech ? [caseForm.tech] : []);
    const now = new Date().toISOString();
    const payload = {
      ...rest, techs,
      tech: techs[0]||caseForm.tech||"",
      warrantyEnd: proj?.warrantyEnd||null,
      leaseEnd:    proj?.leaseEnd||null,
      site: caseForm.site==="__other__" ? "" : caseForm.site,
      updatedAt: now,
      // activityAt เฉพาะตอนสร้างเคสใหม่ ไม่ใช่แก้ไข
      ...(!editCase && { activityAt: now }),
    };
    const ok = await commitWrite(
      setDoc(doc(db,"cases",editCase||Date.now().toString()), payload),
      editCase?"แก้ไขเคสเรียบร้อย":"บันทึกเคสเรียบร้อย"
    );
    if(ok){ setCaseModal(false); setEditCase(null); }
    if(ok && editCase && payload.status==="done"){
      const prev = cases.find(x=>x.id===editCase);
      if(prev && prev.status!=="done" && !prev.knowledgeId) setKbCase({ ...prev, ...payload, id: editCase });
    }
    setSaving(false);
  }
  // ยืนยันลบเคส/โครงการด้วยหน้าต่างตามธีม (uiConfirm)
  useEffect(()=>{
    if(!delCase) return;
    const cs=cases.find(x=>x.id===delCase);
    uiConfirm(`ลบเคส "${cs?.title||""}"?\n\nเคสนี้จะถูกลบถาวร กู้คืนไม่ได้`).then(ok=>{ if(ok) deleteCase(delCase); else setDelCase(null); });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[delCase]);
  useEffect(()=>{
    if(!delProj) return;
    const pj=projects.find(x=>x.id===delProj);
    uiConfirm(`ลบโครงการ "${pj?.name||""}"?\n\nโครงการและเคสทั้งหมดในโครงการจะถูกลบถาวร กู้คืนไม่ได้`).then(ok=>{ if(ok) removeProj(delProj); else setDelProj(null); });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[delProj]);

  async function deleteCase(id){
    const c = cases.find(x=>x.id===id);
    const proj = projects.find(p=>p.id===c?.projectId);
    // บันทึก log ก่อนลบ
    try {
      await addDoc(collection(db,"deletedCases"), {
        caseTitle:   c?.title||"ไม่ระบุ",
        projectName: proj?.name||"ไม่ระบุ",
        projectId:   c?.projectId||null,
        deletedBy:   currentUser?.name||"ไม่ระบุ",
        deletedAt:   new Date().toISOString(),
      });
    } catch(e){ console.error("log delete failed", e); }
    const ok = await commitWrite(deleteDoc(doc(db,"cases",id)), "ลบเคสแล้ว");
    if(ok){ setDelCase(null); setDetailCase(null); }
  }

  // ── Notification actions ──
  const unreadCount = notifications.filter(n=>!n.read).length;
  async function markNotifRead(nid){
    try { await setDoc(doc(db,"notifications",nid),{ read:true },{ merge:true }); }
    catch(e){ console.error("markNotifRead error:",e); }
  }
  async function markAllRead(){
    try {
      const batch = writeBatch(db);
      notifications.filter(x=>!x.read).forEach(n=>{
        batch.set(doc(db,"notifications",n.id),{ read:true },{ merge:true });
      });
      await batch.commit();
    } catch(e){ console.error("markAllRead error:",e); showToast("อ่านทั้งหมดไม่สำเร็จ ลองใหม่"); }
  }

  // ── Case log actions ──
  async function saveUpdate(updated){
    if(saving) return;
    setSaving(true);
    const now = new Date().toISOString();
    const prev = cases.find(x=>x.id===updated.id);
    const ok = await commitWrite(setDoc(doc(db,"cases",updated.id), {...updated, updatedAt: now, activityAt: now}), "อัปเดตความคืบหน้าแล้ว");
    if(ok) setUpdateCase(null);
    if(ok && updated.status==="done" && prev?.status!=="done" && !updated.knowledgeId) setKbCase(updated);
    setSaving(false);
  }
  async function saveChecklist(updated){
    if(saving) return;
    setSaving(true);
    const ok = await commitWrite(setDoc(doc(db,"cases",updated.id), {...updated, updatedAt: new Date().toISOString()}), "บันทึก Checklist แล้ว");
    if(ok) setDetailCase(updated);
    setSaving(false);
  }

  async function saveOnsite(data, recordId) {
    if (saving) return;
    setSaving(true);
    try {
      // dev อนุมัติ Onsite ได้เหมือน admin — อย่าเช็คแค่ "admin"
      const isAdmin = isAdminOrDev;
      const id = recordId || Date.now().toString();
      const payload = {
        ...data,
        createdBy: data.createdBy || currentUser?.name || "",
        createdByUid: currentUser?.id || "",
        updatedAt: new Date().toISOString(),
      };
      if (!recordId) payload.createdAt = new Date().toISOString();
      await setDoc(doc(db,"onsiteRecords",id), payload, { merge: true });

      // แจ้ง admin ถ้าเป็น user บันทึก (สถานะ pending)
      if (!isAdmin && payload.status === "pending") {
        const admins = users.filter(u => ["admin","dev"].includes(u.role));
        const batch = writeBatch(db);
        admins.forEach(a => {
          batch.set(doc(db,"notifications",Date.now().toString()+a.id.slice(0,4)), {
            type:"onsite", toUid:a.id, toName:a.name,
            fromName:currentUser?.name||"", onsiteId:id,
            message:`ขอ Onsite: ${data.projectName||""} (${(data.totalCost||0).toLocaleString()} บ.)`,
            createdAt:new Date().toISOString(), read:false,
          });
        });
        await batch.commit();
      }
      showToast(recordId ? "แก้ไข Onsite แล้ว" : "บันทึก Onsite แล้ว", "success");
    } catch(e) { console.error(e); showToast("บันทึกไม่สำเร็จ ลองใหม่"); }
    setSaving(false);
  }

  async function approveOnsite(recordId, status) {
    try {
      const rec = onsiteRecords.find(r => r.id === recordId);
      await setDoc(doc(db,"onsiteRecords",recordId), {
        status,
        approvedBy: currentUser?.name || "",
        approvedAt: new Date().toISOString(),
      }, { merge: true });
      // แจ้งเจ้าของกลับ
      if (rec?.createdByUid) {
        const statusText = status==="approved" ? "อนุมัติแล้ว ✅" : status==="rejected" ? "ไม่อนุมัติ ❌" : "คืนเป็นรออนุมัติ";
        await setDoc(doc(db,"notifications",Date.now().toString()), {
          type:"onsite", toUid:rec.createdByUid, toName:rec.createdBy||"",
          fromName:currentUser?.name||"", onsiteId:recordId,
          message:`Onsite ${rec.projectName||""} — ${statusText}`,
          createdAt:new Date().toISOString(), read:false,
        });
      }
      showToast(status==="approved"?"อนุมัติแล้ว":status==="rejected"?"ไม่อนุมัติแล้ว":"คืนสถานะแล้ว", "success");
    } catch(e) { console.error(e); showToast("ดำเนินการไม่สำเร็จ"); }
  }

  async function deleteOnsite(recordId) {
    try {
      await deleteDoc(doc(db,"onsiteRecords",recordId));
      showToast("ลบรายการ Onsite แล้ว", "success");
    } catch(e) { console.error(e); showToast("ลบไม่สำเร็จ ลองใหม่"); }
  }

  async function saveHandover(updated){
    if(saving) return;
    setSaving(true);
    const batch = writeBatch(db);
    const now = new Date().toISOString();
    batch.set(doc(db,"cases",updated.id), {...updated, updatedAt: now, activityAt: now});
    const log = updated.handoverLog||[];
    const latest = log[log.length-1];
    let toUser = null;
    if(latest){
      toUser = users.find(u=>u.name===latest.to)||null;
      if(toUser){
        batch.set(doc(db,"notifications",Date.now().toString()), {
          type:"handover", toUid:toUser.id, toName:toUser.name,
          fromName:latest.from, caseTitle:updated.title, caseId:updated.id,
          note:latest.note||"", createdAt:new Date().toISOString(), read:false,
        });
      }
    }
    const ok = await commitWrite(batch.commit(), "ส่งต่องานเรียบร้อย");
    if(ok){
      setHandoverCase(null);
      if(toUser && latest){
        fetch("/api/send-notification",{
          method:"POST", headers:{"Content-Type":"application/json"},
          body:JSON.stringify({ toUid:toUser.id, title:`งานใหม่จาก ${latest.from}`, body:updated.title, caseId:updated.id }),
        }).catch(e=>console.warn("send-notification fetch error:", e));
      }
    }
    setSaving(false);
  }

  // ── Project actions ──
  function handleImportFile(e) {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (evt) => {
      const XLSX = await import("xlsx");
      const wb = XLSX.read(evt.target.result, { type:"binary" });
      const ws = wb.Sheets[wb.SheetNames[0]];
      // ลองอ่านแบบปกติก่อน ถ้าไม่เจอชื่อโครงการ ให้ข้าม header แถวแรก
      let rows = XLSX.utils.sheet_to_json(ws, { defval:"" });
      const hasThai = rows.length>0 && rows[0]["ชื่อโครงการ"]!==undefined;
      // ไฟล์ NetSuite (Projects*.xlsx) หัวตารางอยู่แถวแรกอยู่แล้ว — ไม่ต้องข้าม
      const hasNetSuite = rows.length>0 && (rows[0]["Project Full Name"]!==undefined || rows[0]["Project ID"]!==undefined);
      const hasSkipHeader = rows.length>0 && rows[0]["ลำดับที่"]==="ลำดับที่";
      if ((!hasThai && !hasNetSuite) || hasSkipHeader) {
        rows = XLSX.utils.sheet_to_json(ws, { defval:"", range:1 });
      }
      // map columns from PMA file
      const fmtDate = v => {
        if (!v) return null;
        if (typeof v === "number") {
          const d = new Date((v - 25569) * 86400000);
          return d.toISOString().slice(0,10);
        }
        const s = String(v).trim();
        if (s.match(/^\d{4}-\d{2}-\d{2}/)) return s.slice(0,10);
        return null;
      };
      const mapped = rows.map((r,i) => {
        // รองรับทั้งไฟล์ MA (ภาษาไทย) และไฟล์ NetSuite (ภาษาอังกฤษ)
        const isPMA = !!r["ชื่อโครงการ"];
        const contractRaw = String(r["ระบบขายขาด/เช่า"]||"").trim();
        const contractType = contractRaw.includes("เช่่า")||contractRaw.includes("เช่า") ? "เช่า"
          : contractRaw.includes("ขายขาด") ? "ขายขาด" : contractRaw||"";
        const warrantyEnd  = fmtDate(isPMA ? r["วันสิ้นสุดระยะประกันของโครงการ"] : r["Contract End Date"]);
        const contractStart= fmtDate(isPMA ? r["วันเริ่มต้นระยะประกันของโครงการ"] : r["Contract Start Date"]);
        const clean = v => String(v||"").replace(/\u00a0/g," ").replace(/\s+/g," ").trim();
        return {
          key: i,
          code:          clean(isPMA ? r["เลขที่โครงการ"] : r["Project ID"]),
          name:          clean(isPMA ? r["ชื่อโครงการ"] : (r["Project Full Name"]||r["Ref. Code"])),
          // NetSuite: "C-0000446 บริษัท ..." → ตัดรหัสลูกค้าออก
          customer:      clean(isPMA ? r["ลูกค้า"] : r["Lead/Customer"]).replace(/^[A-Z]-\d+\s+/, ""),
          contractType,
          contractStart,
          warrantyEnd,
          leaseEnd:      contractType==="เช่า" ? warrantyEnd : null,
          projectStatus: clean(isPMA ? r["สถานะของโครงการ"] : r["Status"]),
        };
      }).filter(r => r.name);
      setImportRows(mapped);
      const sel = {};
      // ตั้งต้น: ไม่เลือกรายการที่ซ้ำ (อาจซ้ำยังเลือกไว้ ให้ผู้ใช้ดูแล้วตัดสินใจ)
      mapped.forEach(r => { sel[r.key] = matchProject(r, projects)?.type !== "dup"; });
      setImportSelected(sel);
      setImportModal(true);
    };
    reader.readAsBinaryString(file);
    e.target.value = "";
  }

  function handleImportCaseFile(e) {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (evt) => {
      const XLSX = await import("xlsx");
      const wb = XLSX.read(evt.target.result, { type:"binary" });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(ws, { defval:"" });
      const statusMap = { "ปิด":"done","รอดำเนินการ":"hold","กำลังดำเนินการ":"inprogress","เปิดเคส":"open","เสร็จสิ้น":"done" };
      const mapped = rows.map((r,i) => ({
        key: i,
        id: String(r["เลขเคส/ID"]||"").trim() || Date.now().toString()+i,
        title: String(r["ชื่อเรื่อง"]||"").trim(),
        site: String(r["ลูกค้า/Site"]||"").trim(),
        projectName: String(r["Project"]||"").trim(),
        type: String(r["ประเภท"]||"อื่นๆ").trim(),
        status: statusMap[String(r["สถานะ"]||"").trim()] || "open",
        techs: String(r["ผู้ดำเนินการ"]||"").split(",").map(x=>x.trim()).filter(Boolean),
        date: String(r["วันที่เปิด"]||"").slice(0,10) || today(),
        note: String(r["หมายเหตุ"]||"").trim(),
      })).filter(r => r.title);
      setImportCaseRows(mapped);
      const sel = {};
      // ตั้งต้น: ไม่เลือกรายการที่ซ้ำ (อาจซ้ำยังเลือกไว้ ให้ผู้ใช้ดูแล้วตัดสินใจ)
      mapped.forEach(r => { sel[r.key] = matchProject(r, projects)?.type !== "dup"; });
      setImportCaseSel(sel);
      setImportCaseModal(true);
    };
    reader.readAsBinaryString(file);
    e.target.value = "";
  }

  async function doImportCases() {
    if (saving) return;
    setSaving(true);
    const toImport = importCaseRows.filter(r => importCaseSel[r.key]);
    const batch = writeBatch(db);
    toImport.forEach(r => {
      const proj = projects.find(p => p.name?.toLowerCase().includes(r.projectName?.toLowerCase()) || r.projectName?.toLowerCase().includes(p.name?.toLowerCase()));
      const now = new Date().toISOString();
      batch.set(doc(db,"cases",r.id), {
        title: r.title,
        site: r.site,
        projectId: proj?.id || "",
        type: r.type,
        status: r.status,
        techs: r.techs,
        tech: r.techs[0]||"",
        date: r.date,
        note: r.note,
        warrantyEnd: proj?.warrantyEnd||null,
        leaseEnd: proj?.leaseEnd||null,
        handoverLog: [],
        updateLog: [],
        updatedAt: now,
        activityAt: now,
      });
    });
    const ok = await commitWrite(batch.commit(), `Import ${toImport.length} เคสแล้ว`);
    if (ok) { setImportCaseModal(false); setImportCaseRows([]); setImportCaseSel({}); }
    setSaving(false);
  }

  async function doImport() {
    if (saving) return;
    setSaving(true);
    const toImport = importRows.filter(r => importSelected[r.key]);
    // กัน import ซ้ำ — เช็คชื่อกับโครงการที่มีอยู่แล้ว
    // ข้ามเฉพาะที่ "ซ้ำ" (รหัสตรง หรือชื่อตรงเมื่อไม่สนช่องว่าง/เครื่องหมาย) — "อาจซ้ำ" ให้ผู้ใช้เลือกเองในหน้าต่าง import
    const newOnly    = toImport.filter(r => matchProject(r, projects)?.type !== "dup");
    const dupCount   = toImport.length - newOnly.length;
    if (newOnly.length === 0) {
      showToast(`ทุกโครงการมีอยู่แล้วในระบบ (${dupCount} รายการซ้ำ)`, "error");
      setSaving(false); return;
    }
    const batch = writeBatch(db);
    newOnly.forEach((r, i) => {
      const pid = Date.now().toString() + i;
      const color = COLOR_OPTS[i % COLOR_OPTS.length];
      batch.set(doc(db,"projects",pid), {
        code: r.code, name: r.name, color,
        customer: r.customer||null,
        contractType: r.contractType||null,
        contractStart: r.contractStart||null,
        warrantyEnd: r.warrantyEnd||null,
        leaseEnd: r.leaseEnd||null,
        hirePurchaseEnd: null,
        projectStatus: r.projectStatus||null,
        sites: [],
      });
    });
    const msg = dupCount > 0
      ? `Import ${newOnly.length} โครงการแล้ว (ข้าม ${dupCount} รายการที่มีอยู่แล้ว)`
      : `Import ${newOnly.length} โครงการแล้ว`;
    const ok = await commitWrite(batch.commit(), msg);
    if (ok) { setImportModal(false); setImportRows([]); setImportSelected({}); refreshProjects(); }
    setSaving(false);
  }

  function openAddProj(){ setEditProjId(null); setNewProjCode(""); setNewProjName(""); setNewProjColor(COLOR_OPTS[0]); setNewProjWarranty(""); setNewProjLease(""); setNewProjSites([]); setNewProjContact({}); setProjModal(true); }
  function openEditProj(p){ setEditProjId(p.id); setNewProjCode(p.code||""); setNewProjName(p.name); setNewProjColor(p.color); setNewProjWarranty(p.warrantyEnd||""); setNewProjLease(p.leaseEnd||""); setNewProjHirePurchase(p.hirePurchaseEnd||""); setNewProjCustomer(p.customer||""); setNewProjContact({ contactName:p.contactName||"", contactPhone:p.contactPhone||"", location:p.location||"" }); setNewProjContractType(p.contractType||""); setNewProjContractStart(p.contractStart||""); setNewProjProjectStatus(p.projectStatus||""); setNewProjSites((p.sites||[]).map(s=>typeof s==="object"?s:{name:s,refCode:"",travelRate:0})); setProjModal(true); }
  async function submitProj(){
    const name=newProjName.trim(); if(!name||saving) return;
    setSaving(true);
    const pid = editProjId||Date.now().toString();
    const warrantyEnd     = newProjWarranty||null;
    const leaseEnd        = newProjLease||null;
    const hirePurchaseEnd = newProjHirePurchase||null;
    const customer      = newProjCustomer.trim()||null;
    const contactName   = (newProjContact.contactName||"").trim()||null;
    const contactPhone  = (newProjContact.contactPhone||"").trim()||null;
    const location      = (newProjContact.location||"").trim()||null;
    const contractType  = newProjContractType||null;
    const contractStart = newProjContractStart||null;
    const projectStatus = newProjProjectStatus||null;
    const batch = writeBatch(db);
    const code = newProjCode.trim();
    batch.set(doc(db,"projects",pid),{ code, name, color:newProjColor, warrantyEnd, leaseEnd, hirePurchaseEnd, customer, contactName, contactPhone, location, contractType, contractStart, projectStatus, sites:newProjSites });
    if(editProjId){
      cases.filter(c=>c.projectId===editProjId).forEach(c=>{
        batch.set(doc(db,"cases",c.id),{ warrantyEnd, leaseEnd, hirePurchaseEnd },{ merge:true });
      });
    }
    const ok = await commitWrite(batch.commit(), editProjId?"บันทึกโครงการแล้ว":"สร้างโครงการแล้ว");
    if(ok){ setNewProjCode(""); setNewProjName(""); setEditProjId(null); setProjModal(false); refreshProjects(); }
    setSaving(false);
  }
  async function removeProj(pid){
    const batch=writeBatch(db);
    batch.delete(doc(db,"projects",pid));
    cases.filter(c=>c.projectId===pid).forEach(c=>batch.delete(doc(db,"cases",c.id)));
    const ok = await commitWrite(batch.commit(), "ลบโครงการแล้ว");
    if(ok) refreshProjects();
    if(ok){ if(view===pid) setView("overview"); setDelProj(null); }
  }

  const scopeCases = view==="overview"?cases:cases.filter(c=>c.projectId===view);
  const stats = {
    total:scopeCases.length,
    open:scopeCases.filter(c=>c.status==="open").length,
    done:scopeCases.filter(c=>c.status==="done").length,
    hold:scopeCases.filter(c=>c.status==="hold").length,
    expiringSoon:scopeCases.filter(c=>soonestEnd(c)<=90).length,
  };

  if(loading) return <FullLoader bg={themeC.bg} text="กำลังโหลดเคส"/>;

  // แถบบน (เมนู ค้นหา Onsite บอร์ดงาน แจ้งเตือน โหมดมืด) ใช้ในทุกหน้าย่อยด้วย
  // ปุ่มที่ต้องเปิดของในหน้าหลัก (เมนู ค้นหา แจ้งเตือน เคสใหม่) จะปิดหน้าย่อยก่อนแล้วค่อยเปิด
  const closeAllPages = () => {
    setAdminPage(false); setDashboardPage(false); setShiftPage(false); setOnsitePage(false); setTaskPage(false);
    setKnowledgePage(false); setOtPage(false); setRobotStatsPage(false); setRobotIssuesPage(false); setDevicesPage(false);
    setRequisitionPage(false); setBrokenPartsPage(false); setSmartPolePage(false); setDeviceReportPage(false); setCaseLogPage(false);
    setProfilePage(false); setLeavePage(false);
  };
  const darkToggle = (
    <NavBar sticky={false}
      onMenuOpen={()=>{ closeAllPages(); setMenuOpen(true); }}
      view="overview" activeProj={null}
      onSearch={()=>{ closeAllPages(); setGlobalSearch(true); setGlobalQ(""); }}
      onOnsite={isAdminOrDev ? ()=>{ closeAllPages(); setOnsitePage(true); } : null}
      onTaskBoard={()=>{ closeAllPages(); setTaskPage(true); }} tasks={tasks} currentUser={currentUser}
      onNotif={e=>{ e.stopPropagation(); closeAllPages(); setNotifOpen(true); }} unreadCount={unreadCount}
      onNewCase={()=>{ closeAllPages(); openAddCase(); }}
      onProfile={()=>{ closeAllPages(); setProfilePage(true); }}
      isMobile={isMobile}
      darkMode={darkMode} onToggleDark={()=>setDarkMode(v=>!v)}
    />
  );
  if(adminPage) return <ThemeContext.Provider value={{ dark: darkMode, c: themeC }}>{darkToggle}<Suspense fallback={<PageLoader/>}><AdminUsers onBack={()=>setAdminPage(false)} currentUser={currentUser} db={db} /></Suspense></ThemeContext.Provider>;
  // Onsite / ใบลา เปิดเฉพาะ admin/dev — บันทึก OT เปิดให้ทุกคน (ผู้ใช้ทั่วไปเห็นเฉพาะรายการตัวเอง)
  if(leavePage && isAdminOrDev) return <ThemeContext.Provider value={{ dark: darkMode, c: themeC }}>{darkToggle}<Suspense fallback={<PageLoader/>}><LeavePage onBack={()=>setLeavePage(false)} currentUser={currentUser} users={users}/></Suspense></ThemeContext.Provider>;
  if(profilePage) return <ThemeContext.Provider value={{ dark: darkMode, c: themeC }}>{darkToggle}<Suspense fallback={<PageLoader/>}><ProfilePage onBack={()=>setProfilePage(false)} currentUser={currentUser} onSignOut={onSignOut}/></Suspense></ThemeContext.Provider>;
  if(otPage) return <ThemeContext.Provider value={{ dark: darkMode, c: themeC }}>{darkToggle}<Suspense fallback={<PageLoader/>}><OTPage onBack={()=>setOtPage(false)}
    projects={projects} users={users} currentUser={currentUser}/></Suspense></ThemeContext.Provider>;
  if(taskPage) return <ThemeContext.Provider value={{ dark: darkMode, c: themeC }}>{darkToggle}<Suspense fallback={<PageLoader/>}><TaskBoard onBack={()=>setTaskPage(false)}
    projects={projects} users={users} cases={cases} currentUser={currentUser}
    tasks={tasks} saving={saving}
    onSaveTask={async(data,id)=>{
      const docId = id||Date.now().toString();
      const isNew = !id;
      const prevTask = id ? (tasks||[]).find(t=>t.id===id) : null;
      try {
        await setDoc(doc(db,"tasks",docId),data,{merge:true});
      } catch (e) {
        showToast(e?.code==="permission-denied" ? "ไม่มีสิทธิ์แก้งานนี้ (เฉพาะ admin หรือผู้รับผิดชอบ)" : "บันทึกงานไม่สำเร็จ","error");
        return;
      }

      const STATUS_LABEL = { todo:"ต้องทำ", accepted:"ต้องทำ", inprogress:"กำลังทำ", done:"เสร็จแล้ว" };
      const normSt = (x) => x==="accepted" ? "todo" : x;
      const batch = writeBatch(db);
      const now = new Date().toISOString();

      if (isNew) {
        // แจ้งผู้รับผิดชอบเมื่อสร้างงานใหม่
        (data.assignees||[]).forEach(name => {
          const u = users.find(x=>x.name===name);
          if (!u || u.id===currentUser?.id) return;
          batch.set(doc(db,"notifications",Date.now().toString()+u.id.slice(0,4)),{
            type:"task", toUid:u.id, toName:name, fromName:currentUser?.name||"",
            message:`มีงานใหม่: "${data.title}"${data.projectName?` (${data.projectName})`:""}`,
            createdAt:now, read:false,
          });
        });
        await batch.commit();
        const others = (data.assignees||[]).some(n=>n!==currentUser?.name);
        showToast(others ? "ลงงานและแจ้งผู้รับผิดชอบแล้ว" : "ลงงานแล้ว","success");
      } else if (!isNew && prevTask && data.status && normSt(prevTask.status) !== normSt(data.status)) {
        // แจ้งผู้สร้างงาน + admin เมื่อมีคนเปลี่ยนสถานะ
        const toNotify = users.filter(u=>(u.role==="admin"||u.id===data.createdByUid||u.name===data.createdBy)&&u.id!==currentUser?.id);
        toNotify.forEach(a=>{
          batch.set(doc(db,"notifications",Date.now().toString()+a.id.slice(0,4)),{
            type:"task", toUid:a.id, toName:a.name, fromName:currentUser?.name||"",
            message:`"${data.title}" → ${STATUS_LABEL[data.status]||data.status}`,
            createdAt:now, read:false,
          });
        });
        await batch.commit();
        showToast(`${STATUS_LABEL[data.status]||data.status}แล้ว`,"success");
      } else if (!isNew) {
        // แจ้งคนที่เพิ่งถูกเพิ่มเป็นผู้รับผิดชอบ
        const added = (data.assignees||[]).filter(n=>!(prevTask?.assignees||[]).includes(n));
        added.forEach(name=>{
          const u = users.find(x=>x.name===name);
          if (!u || u.id===currentUser?.id) return;
          batch.set(doc(db,"notifications",Date.now().toString()+u.id.slice(0,4)),{
            type:"task", toUid:u.id, toName:name, fromName:currentUser?.name||"",
            message:`มอบงานให้คุณ: "${data.title}"${data.projectName?` (${data.projectName})`:""}`,
            createdAt:now, read:false,
          });
        });
        if (added.length) await batch.commit();
        if ((data.comments||[]).length === (prevTask?.comments||[]).length) showToast("บันทึกแล้ว","success");
      }
    }}
    onDeleteTask={async(id)=>{
      await deleteDoc(doc(db,"tasks",id));
      showToast("ลบงานแล้ว","success");
    }}
    onConvertToCase={async(task)=>{
      const proj = projects.find(p=>p.id===task.projectId);
      const now = new Date().toISOString();
      const cid = Date.now().toString();
      await setDoc(doc(db,"cases",cid),{
        title:task.title, projectId:task.projectId,
        warrantyEnd:proj?.warrantyEnd||null, leaseEnd:proj?.leaseEnd||null,
        site:task.site||"", type:task.type||"อื่นๆ",
        techs:task.assignees||[], tech:(task.assignees||[])[0]||"",
        status:"open", note:task.note||"", date:today(),
        handoverLog:[], updateLog:[],
        fromTaskId:task.id,
        updatedAt:now, activityAt:now,
      });
      await setDoc(doc(db,"tasks",task.id),{caseId:cid,updatedAt:now},{merge:true});
      showToast("สร้างเคสจากงานแล้ว","success");
    }}/></Suspense></ThemeContext.Provider>;
  if(onsitePage && isAdminOrDev) return <ThemeContext.Provider value={{ dark: darkMode, c: themeC }}>{darkToggle}<Suspense fallback={<PageLoader/>}><OnsitePage onBack={()=>setOnsitePage(false)} projects={projects} users={users} currentUser={currentUser} onsiteRecords={onsiteRecords} onSaveOnsite={saveOnsite} onApproveOnsite={approveOnsite} onDeleteOnsite={deleteOnsite} saving={saving}/></Suspense></ThemeContext.Provider>;
  if(shiftPage) return <ThemeContext.Provider value={{ dark: darkMode, c: themeC }}>{darkToggle}<Suspense fallback={<PageLoader/>}><ShiftCalendar onBack={()=>setShiftPage(false)} currentUser={currentUser} users={users} shiftTypes={shiftTypes} shifts={shifts} userSchedules={userSchedules} shiftMembers={shiftMembers} refreshSchedules={refreshSchedules} refreshShiftTypes={refreshShiftTypes} refreshShiftMembers={refreshShiftMembers} refreshShifts={refreshShifts}/></Suspense></ThemeContext.Provider>;
  if(knowledgePage) return <ThemeContext.Provider value={{ dark: darkMode, c: themeC }}>{darkToggle}<Suspense fallback={<PageLoader/>}><KnowledgeHub onBack={()=>setKnowledgePage(false)} currentUser={currentUser}/></Suspense></ThemeContext.Provider>;
  if(robotStatsPage) return <ThemeContext.Provider value={{ dark: darkMode, c: themeC }}>{darkToggle}<Suspense fallback={<PageLoader/>}><RobotStatsPage onBack={()=>setRobotStatsPage(false)} projects={projects} currentUser={currentUser}/></Suspense></ThemeContext.Provider>;
  if(caseLogPage) return <ThemeContext.Provider value={{ dark: darkMode, c: themeC }}>{darkToggle}<Suspense fallback={<PageLoader/>}><CaseLogPage onBack={()=>setCaseLogPage(false)} currentUser={currentUser}/></Suspense></ThemeContext.Provider>;
  if(robotIssuesPage) return <ThemeContext.Provider value={{ dark: darkMode, c: themeC }}>{darkToggle}<Suspense fallback={<PageLoader/>}><RobotIssuesPage onBack={()=>setRobotIssuesPage(false)} currentUser={currentUser}/></Suspense></ThemeContext.Provider>;
  if(devicesPage) return <ThemeContext.Provider value={{ dark: darkMode, c: themeC }}>{darkToggle}<Suspense fallback={<PageLoader/>}><DevicesPage onBack={()=>setDevicesPage(false)} currentUser={currentUser}/></Suspense></ThemeContext.Provider>;
  if(brokenPartsPage) return <ThemeContext.Provider value={{ dark: darkMode, c: themeC }}>{darkToggle}<Suspense fallback={<PageLoader/>}><BrokenPartsPage onBack={()=>setBrokenPartsPage(false)} currentUser={currentUser} projects={projects} isAdminOrDev={isAdminOrDev}/></Suspense></ThemeContext.Provider>;
  if(requisitionPage) return <ThemeContext.Provider value={{ dark: darkMode, c: themeC }}>{darkToggle}<Suspense fallback={<PageLoader/>}><RequisitionPage onBack={()=>setRequisitionPage(false)} currentUser={currentUser} projects={projects}/></Suspense></ThemeContext.Provider>;
  if(deviceReportPage) return <ThemeContext.Provider value={{ dark: darkMode, c: themeC }}>{darkToggle}<Suspense fallback={<PageLoader/>}><DeviceReportPage onBack={()=>setDeviceReportPage(false)}/></Suspense></ThemeContext.Provider>;
  if(smartPolePage) return <ThemeContext.Provider value={{ dark: darkMode, c: themeC }}>{darkToggle}<Suspense fallback={<PageLoader/>}><SmartPolePage onBack={()=>setSmartPolePage(false)}/></Suspense></ThemeContext.Provider>;
  if(dashboardPage && isAdminOrDev) return <ThemeContext.Provider value={{ dark: darkMode, c: themeC }}>{darkToggle}<Suspense fallback={<PageLoader/>}><Dashboard onBack={()=>setDashboardPage(false)} cases={cases} projects={projects} users={users} deletedCases={deletedCases} onsiteRecords={onsiteRecords}/></Suspense></ThemeContext.Provider>;

  return (
    <ThemeContext.Provider value={{ dark: darkMode, c: themeC }}>
    <div style={{ minHeight:"100vh",background:themeC.bg,fontFamily:"'Geist','Noto Sans Thai',system-ui,sans-serif",color:themeC.text900,overflowX:"hidden" }}>
      <style>{`
        
        *{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
        ::-webkit-scrollbar{width:4px;background:${themeC.borderSoft}}
        ::-webkit-scrollbar-thumb{background:${themeC.border};border-radius:4px}
        input::placeholder,textarea::placeholder{color:${themeC.text400}}
        select option{background:var(--select-bg,${themeC.card})}
        input:focus,select:focus,textarea:focus{border-color:${themeC.text400} !important;box-shadow:0 0 0 3px ${themeC.borderSoft} !important;outline:none}
        .notif-backdrop{ position:fixed; inset:0; z-index:500; }
        .notif-handle{ display:none; }
        @media (min-width: 768px){
          .notif-backdrop{ background:transparent; }
          .notif-panel{ position:absolute; top:64px; right:16px; width:360px; max-height:70vh;
            background:${themeC.card}; border:1px solid ${themeC.border}; border-radius:14px;
            box-shadow:0 12px 40px rgba(0,0,0,.15); display:flex; flex-direction:column; overflow:hidden; }
        }
        @media (max-width: 767px){
          .notif-backdrop{ background:rgba(0,0,0,.55); backdrop-filter:blur(4px);
            display:flex; align-items:flex-end; justify-content:center; }
          .notif-panel{ background:${themeC.card}; border-radius:20px 20px 0 0; width:100%;
            height:75vh; display:flex; flex-direction:column; box-shadow:0 -8px 40px rgba(0,0,0,.2); }
          .notif-handle{ display:block; width:40px; height:4px; background:${themeC.border};
            border-radius:2px; margin:12px auto 0; }
        }
      `}</style>

      {/* TOP NAV */}
      <NavBar
        onMenuOpen={()=>setMenuOpen(true)}
        view={view} activeProj={activeProj}
        onSearch={()=>{ setGlobalSearch(true); setGlobalQ(""); }}
        onOnsite={isAdminOrDev ? ()=>setOnsitePage(true) : null}
        onTaskBoard={()=>setTaskPage(true)} tasks={tasks} currentUser={currentUser}
        onNotif={e=>{ e.stopPropagation(); setNotifOpen(v=>!v); }} unreadCount={unreadCount}
        onNewCase={openAddCase}
        onProfile={()=>setProfilePage(true)}
        isMobile={isMobile}
        darkMode={darkMode} onToggleDark={()=>setDarkMode(v=>!v)}
      />

      {/* DRAWER */}
      <Drawer
        open={menuOpen} onClose={()=>setMenuOpen(false)}
        currentUser={currentUser} onSignOut={onSignOut}
        isAdminOrDev={isAdminOrDev}
        view={view} setView={setView} setFilterStat={setFilterStat}
        cases={cases} projects={projects}
        setDashboardPage={setDashboardPage}
        setShiftPage={setShiftPage} setOnsitePage={setOnsitePage}
        setOtPage={setOtPage} setLeavePage={setLeavePage} setKnowledgePage={setKnowledgePage}
        setRobotStatsPage={setRobotStatsPage}
        setRobotIssuesPage={setRobotIssuesPage}
        setDevicesPage={setDevicesPage}
        setRequisitionPage={setRequisitionPage}
        setBrokenPartsPage={setBrokenPartsPage}
        setSmartPolePage={setSmartPolePage}
        setDeviceReportPage={setDeviceReportPage}
        setAssistantPage={openAssistant}
        setCaseLogPage={setCaseLogPage}
        isDev={currentUser?.role==="dev"}
        onlineCount={onlineUsers.length}
        setShowOnlineUsers={setShowOnlineUsers}
        setAdminPage={setAdminPage} setProfilePage={setProfilePage}
        openAddProj={openAddProj}
        handleImportFile={handleImportFile}
        handleImportCaseFile={handleImportCaseFile}
      />

      {/* MAIN CONTENT */}
      <div style={{ padding:"16px 16px 100px" }}>
        {view!=="overview" && (
          <div style={{ display:"flex",alignItems:"center",gap:6,marginBottom:14 }}>
            <button onClick={()=>setView("overview")} style={{ background:"none",border:"none",
              color:themeC.text400,cursor:"pointer",fontFamily:"inherit",fontSize:13,padding:0 }}>ภาพรวม</button>
            <span style={{ color:themeC.text400 }}>›</span>
            <span style={{ fontSize:13,fontWeight:600,color:themeC.text900,flex:1,
              overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap" }}>{activeProj?.name}</span>
            {activeProj && (<>
              <button onClick={()=>openEditProj(activeProj)}
                style={{ background:"transparent",border:`1px solid ${themeC.border}`,borderRadius:7,
                  padding:"4px 10px",fontSize:12,cursor:"pointer",fontFamily:"inherit",
                  color:themeC.text900,fontWeight:600,whiteSpace:"nowrap" }}>แก้ไขโครงการ</button>
              <button onClick={()=>setDelProj(activeProj.id)}
                style={{ background:"transparent",border:"none",borderRadius:7,
                  padding:"4px 10px",fontSize:12,cursor:"pointer",fontFamily:"inherit",
                  color:themeC.danger,fontWeight:600,whiteSpace:"nowrap" }}>ลบ</button>
            </>)}
          </div>
        )}
        {view!=="overview" && activeProj && (activeProj.contactName||activeProj.contactPhone||activeProj.location) && (
          <div style={{ display:"flex",flexWrap:"wrap",gap:"6px 14px",alignItems:"center",marginTop:-6,marginBottom:14,
            fontSize:13,color:themeC.text500 }}>
            {activeProj.contactName && <span>ผู้ติดต่อ: {activeProj.contactName}</span>}
            {activeProj.contactPhone && (
              <a href={`tel:${activeProj.contactPhone.replace(/[^\d+]/g,"")}`}
                style={{ color:themeC.text900,textDecoration:"underline",fontWeight:600 }}>{activeProj.contactPhone}</a>
            )}
            {activeProj.location && (
              <a href={mapsUrl(activeProj.location)} target="_blank" rel="noopener noreferrer"
                style={{ color:themeC.text900,textDecoration:"underline",fontWeight:600 }}>เปิดแผนที่</a>
            )}
          </div>
        )}
        {view==="overview" && (()=>{
          // แจ้งเตือนสัญญาใกล้หมด (≤30 วัน) — คำนวณจาก cases ที่โหลดมาแล้ว ไม่เพิ่ม reads
          const warn = [];
          cases.forEach(c=>{
            const wd=daysLeft(c.warrantyEnd), ld=daysLeft(c.leaseEnd), hd=daysLeft(c.hirePurchaseEnd);
            if(wd!==null&&wd>=0&&wd<=30) warn.push({type:"ประกัน",days:wd,title:c.title,id:c.id});
            if(ld!==null&&ld>=0&&ld<=30) warn.push({type:"สัญญาเช่า",days:ld,title:c.title,id:c.id});
            if(hd!==null&&hd>=0&&hd<=30) warn.push({type:"เช่าซื้อ",days:hd,title:c.title,id:c.id});
          });
          if(warn.length===0) return null;
          warn.sort((a,b)=>a.days-b.days);
          const soonest = warn[0];
          const caseCount = new Set(warn.map(w=>w.id)).size; // เคสเดียวอาจมีทั้งประกันและสัญญาเช่าใกล้หมด
          return (
            <div onClick={()=>setFilterStat("__exp")}
              style={{ background:themeC.card,borderStyle:"solid",borderWidth:"1px 1px 1px 3px",borderColor:`${themeC.border} ${themeC.border} ${themeC.border} ${themeC.warn}`,borderRadius:8,
                padding:"12px 16px",marginBottom:16,cursor:"pointer",display:"flex",
                alignItems:"center",gap:12 }}>
              <div style={{ flex:1,minWidth:0 }}>
                <div style={{ fontSize:13,fontWeight:600,color:themeC.text900 }}>
                  มี {caseCount} เคสใกล้หมดภายใน 30 วัน{warn.length>caseCount ? ` (${warn.length} รายการ)` : ""}
                </div>
                <div style={{ fontSize:12,color:themeC.text500,marginTop:2,overflow:"hidden",
                  textOverflow:"ellipsis",whiteSpace:"nowrap" }}>
                  เร็วที่สุด: {soonest.type} "{soonest.title}" เหลือ {soonest.days} วัน
                </div>
              </div>
              <span style={{ fontSize:12,color:themeC.text500,fontWeight:600,flexShrink:0 }}>ดูทั้งหมด →</span>
            </div>
          );
        })()}
        <div style={{ display:"grid",gridTemplateColumns:"repeat(5,1fr)",gap:8,marginBottom:16 }}>
          {[
            {label:"ทั้งหมด",      val:stats.total,        dot:null, key:"all"},
            {label:"เปิดเคส",      val:stats.open,         dot:statusColor("open",darkMode), key:"open"},
            {label:"เสร็จ",        val:stats.done,         dot:statusColor("done",darkMode), key:"done"},
            {label:"รอดำเนินการ",  val:stats.hold,         dot:statusColor("hold",darkMode), key:"hold"},
            {label:"ใกล้หมด",     val:stats.expiringSoon, dot:themeC.warn, key:"__exp"},
          ].map(s=>(
            <div key={s.key} onClick={()=>setFilterStat(filterStat===s.key?"all":s.key)}
              style={{ background:themeC.card,
                border:`1px solid ${filterStat===s.key?themeC.ink:themeC.border}`,
                boxShadow:filterStat===s.key?`inset 0 0 0 1px ${themeC.ink}`:"none",
                borderRadius:8,padding:isMobile?"12px 8px":"12px 16px",cursor:"pointer",textAlign:isMobile?"center":"left" }}>
              <div style={{ fontSize:12,color:themeC.text500,fontWeight:400,display:"flex",alignItems:"center",
                justifyContent:isMobile?"center":"flex-start",gap:6,whiteSpace:"nowrap",overflow:"hidden" }}>
                {s.dot && <span style={{ width:6,height:6,borderRadius:"50%",background:s.dot,flexShrink:0 }}/>}{s.label}</div>
              <div style={{ fontSize:isMobile?20:24,fontWeight:600,color:themeC.text900,lineHeight:1,marginTop:8,letterSpacing:"-0.02em" }}>{s.val}</div>
            </div>
          ))}
        </div>
        <div style={{ position:"relative",marginBottom:14 }}>
          <span style={{ position:"absolute",left:12,top:"50%",transform:"translateY(-50%)",color:themeC.text400,display:"inline-flex" }}><Icon name="search" size={16}/></span>
          <input placeholder="ค้นหาเคส หรือโครงการ..." value={search} onChange={e=>setSearch(e.target.value)}
            style={{ ...IS({ paddingLeft:36,borderRadius:8,fontSize:14 }), height:40, background:themeC.card, borderColor:themeC.border, color:themeC.text900 }}/>
          {/* Dropdown ผลการค้นหาโครงการ */}
          {search.trim().length>=1 && (() => {
            const q = search.trim().toLowerCase();
            const matchProjs = projects.filter(p =>
              p.name?.toLowerCase().includes(q) || p.code?.toLowerCase().includes(q)
            ).slice(0,6);
            if (matchProjs.length===0) return null;
            return (
              <div style={{ position:"absolute",top:"100%",left:0,right:0,zIndex:50,
                background:themeC.card,border:`1px solid ${themeC.border}`,borderRadius:8,
                boxShadow:"0 8px 24px rgba(0,0,0,.12)",marginTop:4,overflow:"hidden" }}>
                <div style={{ padding:"6px 12px",fontSize:10,color:themeC.text400,fontWeight:600,
                  textTransform:"uppercase",letterSpacing:1,borderBottom:`1px solid ${themeC.borderSoft}` }}>
                  โครงการที่ตรงกัน
                </div>
                {matchProjs.map(p => (
                  <div key={p.id} onClick={()=>{ setView(p.id); setSearch(""); setFilterStat("all"); }}
                    style={{ padding:"10px 14px",cursor:"pointer",display:"flex",alignItems:"center",gap:10,
                      borderBottom:`1px solid ${themeC.borderSoft}` }}
                    onMouseEnter={e=>e.currentTarget.style.background=themeC.bg}
                    onMouseLeave={e=>e.currentTarget.style.background="transparent"}>
                    <span style={{ width:10,height:10,borderRadius:"50%",background:p.color||"#a1a1aa",flexShrink:0 }}/>
                    <div style={{ flex:1,minWidth:0 }}>
                      <div style={{ fontSize:13,fontWeight:600,color:themeC.text900,
                        overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap" }}>{p.name}</div>
                      {p.code&&<div style={{ fontSize:11,color:themeC.text400 }}>{p.code}</div>}
                    </div>
                    <span style={{ fontSize:11,color:themeC.text400,flexShrink:0 }}>
                      {cases.filter(c=>c.projectId===p.id).length} เคส
                    </span>
                  </div>
                ))}
              </div>
            );
          })()}
        </div>
        {/* ตัวกรอง: แถบเดียว ความสูง 32 เท่ากันทุกช่อง */}
        {(()=>{
          const ctl = { height:32,background:themeC.card,border:`1px solid ${themeC.border}`,borderRadius:8,color:themeC.text900,
            padding:"0 12px",fontSize:13,outline:"none",fontFamily:"inherit",cursor:"pointer" };
          const presets = [
            { label:"วันนี้",    fn:()=>{ const t=today(); setDateFrom(t); setDateTo(t); },
              active:()=>{ const t=today(); return dateFrom===t&&dateTo===t; }},
            { label:"7 วัน",    fn:()=>{ const t=today(); setDateFrom(addDays(t,-6)); setDateTo(t); },
              active:()=>{ const t=today(); return dateFrom===addDays(t,-6)&&dateTo===t; }},
            { label:"30 วัน",   fn:()=>{ const t=today(); setDateFrom(addDays(t,-29)); setDateTo(t); },
              active:()=>{ const t=today(); return dateFrom===addDays(t,-29)&&dateTo===t; }},
            { label:"เดือนนี้", fn:()=>{ const n=new Date(); setDateFrom(n.getFullYear()+"-"+(String(n.getMonth()+1).padStart(2,"0"))+"-01"); setDateTo(today()); },
              active:()=>{ const n=new Date(); return dateFrom===n.getFullYear()+"-"+(String(n.getMonth()+1).padStart(2,"0"))+"-01"&&dateTo===today(); }},
          ];
          const seg = (items, isOn, onPick) => (
            <div style={{ display:"inline-flex",alignItems:"center",height:32,background:themeC.borderSoft,borderRadius:8,padding:2,gap:2,flexShrink:0 }}>
              {items.map(it=>{ const on=isOn(it); return (
                <button key={it.key} onClick={()=>onPick(it)}
                  style={{ height:28,padding:"0 12px",borderRadius:6,border:"none",cursor:"pointer",fontFamily:"inherit",
                    fontSize:13,fontWeight:500,whiteSpace:"nowrap",
                    background:on?themeC.card:"transparent",color:on?themeC.ink:themeC.text500,
                    boxShadow:on?"0 1px 2px rgba(0,0,0,.08)":"none" }}>{it.label}</button>
              ); })}
            </div>
          );
          const hasFilter = dateFrom||dateTo||filterTech!=="all";
          return (
            <div style={{ marginBottom:16 }}>
              <div style={{ display:"flex",gap:8,overflowX:"auto",paddingBottom:4,marginBottom:8 }}>
                {seg([{key:"all",label:"ทั้งหมด"},...STATUS_OPTS.map(x=>({key:x.value,label:x.label}))],
                  it=>filterStat===it.key, it=>setFilterStat(it.key))}
              </div>
              <div style={{ display:"flex",gap:8,flexWrap:"wrap",alignItems:"center" }}>
                <input type="date" value={dateFrom} onChange={e=>setDateFrom(e.target.value)} aria-label="ตั้งแต่วันที่" style={ctl}/>
                <span style={{ fontSize:13,color:themeC.text400 }}>–</span>
                <input type="date" value={dateTo} onChange={e=>setDateTo(e.target.value)} aria-label="ถึงวันที่" style={ctl}/>
                {seg(presets.map(x=>({...x,key:x.label})), it=>it.active(), it=>it.fn())}
                <select value={filterTech} onChange={e=>setFilterTech(e.target.value)} aria-label="ผู้ดำเนินการ"
                  style={{ ...ctl,minWidth:180,color:filterTech==="all"?themeC.text500:themeC.text900 }}>
                  <option value="all">ผู้ดำเนินการ: ทุกคน</option>
                  {users.filter(u=>u.role!=="pending").sort((a,b)=>a.name.localeCompare(b.name)).map(u=>(
                    <option key={u.id} value={u.name}>{u.name}{u.role==="admin"?" (Admin)":""}</option>
                  ))}
                </select>
                {hasFilter && (
                  <button onClick={()=>{ setDateFrom(""); setDateTo(""); setFilterTech("all"); }}
                    style={{ height:32,background:"transparent",border:"none",color:themeC.text500,borderRadius:8,
                      padding:"0 8px",fontSize:13,cursor:"pointer",fontFamily:"inherit",display:"inline-flex",alignItems:"center",gap:4 }}>
                    <Icon name="x" size={14}/>ล้างตัวกรอง
                  </button>
                )}
              </div>
            </div>
          );
        })()}
        {view==="overview" && projects.length>0 && (
          <div style={{ marginBottom:16 }}>
            <div style={{ fontSize:14,color:themeC.text900,fontWeight:600,marginBottom:8 }}>โครงการ <span style={{ color:themeC.text400,fontWeight:400 }}>{projects.length}</span></div>
            <div style={{ display:"flex",gap:8,overflowX:"auto",paddingBottom:4 }}>
              {projects.map(p=>{
                const pl=cases.filter(c=>c.projectId===p.id);
                return (
                  <div key={p.id} onClick={()=>setView(p.id)}
                    onMouseEnter={e=>e.currentTarget.style.borderColor=themeC.text400}
                    onMouseLeave={e=>e.currentTarget.style.borderColor=themeC.border}
                    style={{ background:themeC.card,border:`1px solid ${themeC.border}`,borderRadius:8,
                      padding:12,cursor:"pointer",flexShrink:0,width:176,height:96,
                      display:"flex",flexDirection:"column",justifyContent:"space-between" }}>
                    <div style={{ display:"flex",gap:8,alignItems:"flex-start" }}>
                      <span style={{ width:6,height:6,borderRadius:"50%",background:p.color||themeC.text400,flexShrink:0,marginTop:7 }}/>
                      <div style={{ fontSize:13,fontWeight:500,color:themeC.text900,lineHeight:1.4,
                        overflow:"hidden",display:"-webkit-box",WebkitLineClamp:2,WebkitBoxOrient:"vertical" }}>{p.name}</div>
                    </div>
                    <div style={{ fontSize:12,color:themeC.text500,paddingLeft:14 }}>
                      <span style={{ color:themeC.text900,fontWeight:600 }}>{pl.filter(x=>x.status==="done").length}</span>/{pl.length} เคสเสร็จ
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        <div style={{ display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:10 }}>
          <div style={{ fontSize:14,color:themeC.text900,fontWeight:600 }}>
            เคส <span style={{ color:themeC.text400,fontWeight:400 }}>{visibleCases.length}</span>
          </div>
          {visibleCases.length>0&&(
            <button onClick={exportToExcel}
              style={{ background:themeC.card,border:`1px solid ${themeC.border}`,color:themeC.text900,
                borderRadius:8,height:32,padding:"0 12px",fontSize:13,fontWeight:500,
                cursor:"pointer",fontFamily:"inherit",display:"flex",alignItems:"center",gap:6 }}>
              <Icon name="download" size={14}/>Export Excel
            </button>
          )}
        </div>
        {visibleCases.length===0 ? (
          <div style={{ background:themeC.card,border:`1px dashed ${themeC.border}`,borderRadius:12,padding:"48px 24px",textAlign:"center",color:themeC.text500 }}>
            <div style={{ fontSize:14,marginBottom:12 }}>ยังไม่มีเคส</div>
            <button onClick={openAddCase} style={{ background:themeC.ink,border:"none",color:themeC.onInk,borderRadius:8,padding:"10px 20px",fontSize:14,fontWeight:600,cursor:"pointer",fontFamily:"inherit" }}>+ บันทึกเคสแรก</button>
          </div>
        ) : (
          <>
            {pagedCases.map(c=>{
              const proj=projects.find(p=>p.id===c.projectId);
              return (
                <CaseCard key={c.id} c={c} proj={proj}
                  showExpiry={filterStat==="__exp"}
                  onClick={()=>setDetailCase(c)}
                  onEdit={()=>openEditCase(c)}
                  onUpdate={()=>setUpdateCase(c)}
                  onHandover={()=>setHandoverCase(c)}
                  onDel={()=>setDelCase(c.id)}
                  />
              );
            })}
            {totalPages > 1 && (
              <div style={{ display:"flex",alignItems:"center",justifyContent:"center",gap:6,marginTop:16,flexWrap:"wrap" }}>
                <button onClick={()=>setPage(p=>Math.max(1,p-1))} disabled={page===1}
                  style={{ background:themeC.card,border:`1px solid ${themeC.border}`,borderRadius:8,
                    height:32,padding:"0 12px",fontSize:13,fontWeight:500,cursor:page===1?"default":"pointer",
                    color:page===1?themeC.text400:themeC.text500,fontFamily:"inherit" }}>←</button>
                {Array.from({length:totalPages},(_,i)=>i+1).map(p=>(
                  <button key={p} onClick={()=>setPage(p)}
                    style={{ background:page===p?themeC.ink:themeC.card,
                      border:`1px solid ${page===p?themeC.ink:themeC.border}`,
                      borderRadius:8,height:32,padding:"0 12px",fontSize:13,fontWeight:500,
                      cursor:"pointer",color:page===p?themeC.onInk:themeC.text500,fontFamily:"inherit",
                      minWidth:38 }}>{p}</button>
                ))}
                <button onClick={()=>setPage(p=>Math.min(totalPages,p+1))} disabled={page===totalPages}
                  style={{ background:themeC.card,border:`1px solid ${themeC.border}`,borderRadius:8,
                    height:32,padding:"0 12px",fontSize:13,fontWeight:500,cursor:page===totalPages?"default":"pointer",
                    color:page===totalPages?themeC.text400:themeC.text500,fontFamily:"inherit" }}>→</button>
                <span style={{ fontSize:12,color:themeC.text400,marginLeft:4 }}>หน้า {page}/{totalPages}</span>
              </div>
            )}
          </>
        )}
      </div>

      {/* ผู้ช่วย AI — ปุ่มลอยมุมซ้ายล่าง + แผงแชทด้านซ้าย */}
      {!assistantOpen && !assistantHasChat && (
        <button onClick={openAssistant} title="ผู้ช่วย AI" aria-label="ผู้ช่วย AI" style={{ position:"fixed",bottom:"calc(24px + env(safe-area-inset-bottom))",left:20,
          background:themeC.card,border:`1px solid ${themeC.border}`,color:themeC.text900,
          height:40,padding:"0 16px 0 12px",borderRadius:20,fontSize:13,fontWeight:500,cursor:"pointer",fontFamily:"inherit",
          boxShadow:"0 4px 16px rgba(0,0,0,.10)",zIndex:40,display:"flex",gap:8,
          alignItems:"center",justifyContent:"center",lineHeight:1 }}><Icon name="sparkle" size={16}/>ผู้ช่วย AI</button>
      )}
      {assistantMounted && (
        <Suspense fallback={null}>
          <AssistantPage open={assistantOpen} onClose={()=>setAssistantOpen(false)}
            onExpand={openAssistant} onChatChange={setAssistantHasChat}
            currentUser={currentUser} cases={cases} projects={projects}/>
        </Suspense>
      )}

      {/* FAB */}
      <button onClick={openAddCase} style={{ position:"fixed",bottom:24,right:20,
        background:themeC.ink,border:"none",color:themeC.onInk,
        width:54,height:54,borderRadius:"50%",fontSize:26,cursor:"pointer",
        boxShadow:"0 4px 14px rgba(0,0,0,.25)",zIndex:40,display:"flex",
        alignItems:"center",justifyContent:"center",lineHeight:1 }}>+</button>

      {/* MODALS */}
      <CaseModal open={caseModal} onClose={()=>setCaseModal(false)}
        editCase={editCase} caseForm={caseForm} setCaseForm={setCaseForm}
        projects={projects} users={users} currentUser={currentUser}
        saving={saving} onSubmit={submitCase}/>

      <DetailModal detailCase={detailCase} onClose={()=>setDetailCase(null)}
        users={users}
        projects={projects}
        onEdit={()=>{ openEditCase(detailCase); setDetailCase(null); }}
        onUpdate={()=>{ setUpdateCase(detailCase); setDetailCase(null); }}
        onHandover={()=>{ setHandoverCase(detailCase); setDetailCase(null); }}
        onDelete={()=>{ setDelCase(detailCase.id); setDetailCase(null); }}
        onChecklist={saveChecklist}
        onKnowledge={()=>{ setKbCase(detailCase); setDetailCase(null); }}
        saving={saving}/>

      {kbCase && (
        <Suspense fallback={null}>
          <CaseToKnowledge caseData={kbCase} project={projects.find(p=>p.id===kbCase.projectId)} currentUser={currentUser}
            onClose={()=>setKbCase(null)} onSaved={()=>showToast("บันทึกลง Knowledge Hub แล้ว","success")}/>
        </Suspense>
      )}

      {globalSearch && (
        <div style={{ position:"fixed",inset:0,zIndex:800,background:"rgba(0,0,0,.6)",
          display:"flex",alignItems:"flex-start",justifyContent:"center",padding:"60px 16px 16px" }}
          onClick={()=>setGlobalSearch(false)}>
          <div style={{ background:themeC.card,borderRadius:12,width:"100%",maxWidth:620,
            maxHeight:"80vh",display:"flex",flexDirection:"column",
            boxShadow:"0 20px 60px rgba(0,0,0,.2)" }}
            onClick={e=>e.stopPropagation()}>
            {/* Search input */}
            <div style={{ padding:"14px 16px",borderBottom:"1px solid var(--c-soft)",display:"flex",alignItems:"center",gap:10 }}>
              <span style={{ fontSize:18,flexShrink:0 }}></span>
              <input autoFocus value={globalQ} onChange={e=>setGlobalQ(e.target.value)}
                placeholder="ค้นหาเคส งาน Onsite โครงการ..."
                style={{ flex:1,border:"none",outline:"none",fontSize:15,fontFamily:"inherit",
                  color:themeC.text900,background:"transparent" }}/>
              {globalQ && <button onClick={()=>setGlobalQ("")}
                style={{ background:"none",border:"none",color:themeC.text400,cursor:"pointer",fontSize:16 }}>✕</button>}
              <button onClick={()=>setGlobalSearch(false)}
                style={{ background:themeC.borderSoft,border:"none",color:themeC.text500,cursor:"pointer",
                  fontSize:12,padding:"4px 10px",borderRadius:6,fontFamily:"inherit" }}>Esc</button>
            </div>
            {/* Results */}
            <div style={{ overflowY:"auto",flex:1,padding:"8px 0" }}>
              {globalQ.trim().length < 2 ? (
                <div style={{ padding:"32px",textAlign:"center",color:themeC.text400,fontSize:13 }}>
                  พิมพ์อย่างน้อย 2 ตัวอักษร
                </div>
              ) : (()=>{
                const q = globalQ.trim().toLowerCase();
                const matchCases = cases.filter(c=>[c.title,c.site,c.note,c.type].some(x=>x?.toLowerCase().includes(q))).slice(0,5);
                const matchTasks = (tasks||[]).filter(t=>[t.title,t.site,t.note,t.projectName].some(x=>x?.toLowerCase().includes(q))).slice(0,5);
                const matchOnsite = (isAdminOrDev ? onsiteRecords||[] : []).filter(r=>[r.projectName,r.site,r.detail,r.scope].some(x=>x?.toLowerCase().includes(q))).slice(0,5);
                const matchProjs = projects.filter(p=>[p.name,p.code,p.customer].some(x=>x?.toLowerCase().includes(q))).slice(0,5);
                const total = matchCases.length+matchTasks.length+matchOnsite.length+matchProjs.length;
                if(total===0) return (
                  <div style={{ padding:"32px",textAlign:"center",color:themeC.text400,fontSize:13 }}>ไม่พบผลลัพธ์</div>
                );
                const Section = ({icon,label,items,render})=>items.length===0?null:(
                  <div>
                    <div style={{ padding:"8px 16px 4px",fontSize:10,color:themeC.text400,fontWeight:600,
                      textTransform:"uppercase",letterSpacing:.5 }}>{icon} {label} ({items.length})</div>
                    {items.map(render)}
                  </div>
                );
                return (
                  <div>
                    <Section icon="" label="โครงการ" items={matchProjs} render={p=>(
                      <div key={p.id} onClick={()=>{ setView(p.id); setFilterStat("all"); setGlobalSearch(false); setGlobalQ(""); }}
                        style={{ padding:"10px 16px",cursor:"pointer",display:"flex",alignItems:"center",gap:10,
                          borderBottom:"1px solid var(--c-soft)" }}
                        onMouseEnter={e=>e.currentTarget.style.background="var(--c-soft)"}
                        onMouseLeave={e=>e.currentTarget.style.background="transparent"}>
                        <span style={{ width:10,height:10,borderRadius:"50%",background:p.color||"#a1a1aa",flexShrink:0 }}/>
                        <div>
                          <div style={{ fontSize:13,fontWeight:600,color:themeC.text900 }}>{p.name}</div>
                          {p.customer&&<div style={{ fontSize:11,color:themeC.text500 }}>{p.customer}</div>}
                        </div>
                      </div>
                    )}/>
                    <Section icon="" label="เคส" items={matchCases} render={c=>{
                      const proj=projects.find(p=>p.id===c.projectId);
                      return (
                      <div key={c.id} onClick={()=>{ setDetailCase(c); setGlobalSearch(false); setGlobalQ(""); }}
                        style={{ padding:"10px 16px",cursor:"pointer",borderBottom:"1px solid var(--c-soft)" }}
                        onMouseEnter={e=>e.currentTarget.style.background="var(--c-soft)"}
                        onMouseLeave={e=>e.currentTarget.style.background="transparent"}>
                        <div style={{ fontSize:13,fontWeight:600,color:themeC.text900 }}>{c.title}</div>
                        <div style={{ fontSize:11,color:themeC.text500,marginTop:2 }}>
                          {proj&&<><span style={{ color:proj.color,marginRight:4 }}>◆</span>{proj.name} · </>}{c.site||""} · {c.date||""}
                        </div>
                      </div>
                    );}}/>
                    <Section icon="" label="งาน (Board)" items={matchTasks} render={t=>{
                      const proj=projects.find(p=>p.id===t.projectId);
                      return (
                      <div key={t.id} onClick={()=>{ setTaskPage(true); setGlobalSearch(false); setGlobalQ(""); }}
                        style={{ padding:"10px 16px",cursor:"pointer",borderBottom:"1px solid var(--c-soft)" }}
                        onMouseEnter={e=>e.currentTarget.style.background="var(--c-soft)"}
                        onMouseLeave={e=>e.currentTarget.style.background="transparent"}>
                        <div style={{ fontSize:13,fontWeight:600,color:themeC.text900 }}>{t.title}</div>
                        <div style={{ fontSize:11,color:themeC.text500,marginTop:2 }}>
                          {proj&&<>{proj.name} · </>}{t.site||""} {t.dueDate&&`· ${t.dueDate}`}
                        </div>
                      </div>
                    );}}/>
                    <Section icon="" label="Onsite" items={matchOnsite} render={r=>(
                      <div key={r.id} onClick={()=>{ setOnsitePage(true); setGlobalSearch(false); setGlobalQ(""); }}
                        style={{ padding:"10px 16px",cursor:"pointer",borderBottom:"1px solid var(--c-soft)" }}
                        onMouseEnter={e=>e.currentTarget.style.background="var(--c-soft)"}
                        onMouseLeave={e=>e.currentTarget.style.background="transparent"}>
                        <div style={{ fontSize:13,fontWeight:600,color:themeC.text900 }}>{r.projectName||r.projectId}</div>
                        <div style={{ fontSize:11,color:themeC.text500,marginTop:2 }}>
                          {r.site&&`${r.site} · `}{r.date||""} · {r.scope||""}
                        </div>
                      </div>
                    )}/>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      <ImportModal
        importModal={importModal} setImportModal={setImportModal}
        importRows={importRows} importSelected={importSelected} setImportSelected={setImportSelected}
        doImport={doImport} saving={saving} projects={projects}
        importCaseModal={importCaseModal} setImportCaseModal={setImportCaseModal}
        importCaseRows={importCaseRows} importCaseSel={importCaseSel} setImportCaseSel={setImportCaseSel}
        doImportCases={doImportCases} cases={cases}
      />
      <ProjectModal open={projModal} onClose={()=>setProjModal(false)}
        newProjCode={newProjCode} setNewProjCode={setNewProjCode}
        editProjId={editProjId}
        newProjName={newProjName} setNewProjName={setNewProjName}
        newProjColor={newProjColor} setNewProjColor={setNewProjColor}
        newProjWarranty={newProjWarranty} setNewProjWarranty={setNewProjWarranty}
        newProjLease={newProjLease} setNewProjLease={setNewProjLease}
        newProjHirePurchase={newProjHirePurchase} setNewProjHirePurchase={setNewProjHirePurchase}
        newProjCustomer={newProjCustomer} setNewProjCustomer={setNewProjCustomer}
        newProjContact={newProjContact} setNewProjContact={setNewProjContact}
        newProjContractType={newProjContractType} setNewProjContractType={setNewProjContractType}
        newProjContractStart={newProjContractStart} setNewProjContractStart={setNewProjContractStart}
        newProjProjectStatus={newProjProjectStatus} setNewProjProjectStatus={setNewProjProjectStatus}
        newProjSites={newProjSites} setNewProjSites={setNewProjSites}
        saving={saving} onSubmit={submitProj}/>

      {notifOpen&&(
        <div className="notif-backdrop" onClick={()=>setNotifOpen(false)}>
          <div className="notif-panel" onClick={e=>e.stopPropagation()}>
            <div className="notif-handle"/>
            <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",
              padding:"14px 18px 12px",borderBottom:"1px solid var(--c-soft)",flexShrink:0 }}>
              <span style={{ fontSize:15,fontWeight:600,color:themeC.text900 }}>การแจ้งเตือน
                {unreadCount>0&&<span style={{ background:"#ef4444",color:"#fff",borderRadius:20,
                  padding:"1px 7px",fontSize:11,fontWeight:600,marginLeft:8 }}>{unreadCount}</span>}
              </span>
              <div style={{ display:"flex",gap:10,alignItems:"center" }}>
                {unreadCount>0&&(
                  <button onClick={markAllRead} style={{ background:"none",border:"none",color:"#2563eb",fontSize:12,cursor:"pointer",fontFamily:"inherit",fontWeight:600 }}>อ่านทั้งหมด</button>
                )}
                <button onClick={()=>setNotifOpen(false)}
                  style={{ background:themeC.borderSoft,border:"none",color:themeC.text500,cursor:"pointer",width:28,height:28,borderRadius:8,fontSize:13,display:"flex",alignItems:"center",justifyContent:"center" }}>✕</button>
              </div>
            </div>
            <div style={{ overflowY:"auto",flex:1 }}>
              {notifications.length===0?(
                <div style={{ padding:"48px 18px",textAlign:"center",color:themeC.text400,fontSize:14 }}>
                  ไม่มีการแจ้งเตือน
                </div>
              ):notifications.map(n=>(
                <div key={n.id} onClick={()=>{ markNotifRead(n.id); setNotifOpen(false); if(n.type==="leave"){ setLeavePage(true); } else if(n.type==="onsite"){ setOnsitePage(true); } else if(n.type==="task"){ setTaskPage(true); } else if(n.type==="ot-approval"){ try{ sessionStorage.setItem("ot-open-approval","1"); }catch{} closeAllPages(); setOtPage(true); } else if(n.caseId){ const c=cases.find(x=>x.id===n.caseId); if(c){ setDetailCase(c); }}}}
                  style={{ padding:"14px 18px",borderBottom:"1px solid var(--c-soft)",background:n.read?themeC.card:themeC.inkSoft,cursor:"pointer",transition:"background .15s" }}>
                  <div style={{ display:"flex",gap:10,alignItems:"flex-start" }}>
                    <div style={{ width:36,height:36,borderRadius:"50%",flexShrink:0,
                      background:themeC.borderSoft,color:themeC.text500,
                      display:"flex",alignItems:"center",justifyContent:"center" }}>
                      <Icon name={n.type==="handover"?"inbox":n.type==="leave"?"leave":n.type==="onsite"?"pin":n.type==="task"?"board":n.type==="ot-approval"?"clock":"bell"} size={16}/>
                    </div>
                    <div style={{ flex:1,minWidth:0 }}>
                      <div style={{ fontSize:14,fontWeight:n.read?400:700,color:themeC.text900,lineHeight:1.5 }}>
                        {n.type==="handover"
                          ? <>{n.fromName} ส่งงาน <span style={{ color:"#2563eb" }}>"{n.caseTitle}"</span> ให้คุณ</>
                          : n.type==="leave"
                          ? <>{n.message||`ใบลาของคุณได้รับการพิจารณาแล้ว`}</>
                          : n.type==="onsite"
                          ? <>{n.message||`รายการ Onsite อัปเดตแล้ว`}</>
                          : n.type==="ot-approval"
                          ? <>{n.message}</>
                          : n.type==="task"
                          ? <>{n.message||`มีงานใหม่มอบหมายให้คุณ`}</>
                          : <>มีผู้ใช้ใหม่: <span style={{ color:"#7c3aed",fontWeight:600 }}>{n.toName}</span></>}
                      </div>
                      {n.note&&<div style={{ fontSize:12,color:themeC.text500,marginTop:3,background:themeC.bg,borderRadius:6,padding:"3px 8px",display:"inline-block" }}>"{n.note}"</div>}
                      <div style={{ fontSize:11,color:themeC.text400,marginTop:4 }}>
                        {n.createdAt?new Date(n.createdAt).toLocaleString("th-TH",{dateStyle:"short",timeStyle:"short"}):""}
                      </div>
                    </div>
                    {!n.read&&<span style={{ width:8,height:8,borderRadius:"50%",background:"#2563eb",flexShrink:0,marginTop:6 }}/>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <UpdateLogModal open={!!updateCase} onClose={()=>setUpdateCase(null)}
        caseData={updateCase} onSave={saveUpdate} currentUser={currentUser}/>
      <HandoverModal open={!!handoverCase} onClose={()=>setHandoverCase(null)}
        caseData={handoverCase} onSave={saveHandover} users={users} currentUser={currentUser}/>

      <Modal open={showOnlineUsers} onClose={()=>setShowOnlineUsers(false)} title="ใครออนไลน์อยู่บ้าง">
        {onlineUsers.length===0 ? (
          <p style={{ color:themeC.text400,fontSize:14,textAlign:"center",padding:"20px 0" }}>ไม่มีใครออนไลน์อยู่ตอนนี้</p>
        ) : onlineUsers.map((u)=>(
          <div key={u.id} style={{ display:"flex",alignItems:"center",gap:10,padding:"10px 0",borderBottom:"1px solid var(--c-soft)" }}>
            <span style={{ width:8,height:8,borderRadius:"50%",background:"#16a34a",flexShrink:0 }}/>
            <div style={{ flex:1,minWidth:0 }}>
              <div style={{ fontSize:14,fontWeight:600,color:themeC.text900 }}>{u.name}</div>
              {u.role&&<div style={{ fontSize:11,color:themeC.text400 }}>{u.role==="admin"?"Admin":u.role==="dev"?"Dev":u.role}</div>}
            </div>
          </div>
        ))}
      </Modal>

      {toast&&(
        <div style={{ position:"fixed",left:"50%",top:64,transform:"translateX(-50%)",zIndex:9999,maxWidth:"90vw",pointerEvents:"none" }}>
          <div style={{ display:"flex",alignItems:"center",gap:10,
            background:toast.type==="error"?"#fef2f2":"#f0fdf4",
            border:`1px solid ${toast.type==="error"?"#fecaca":"#bbf7d0"}`,
            color:toast.type==="error"?"#b91c1c":"#15803d",
            borderRadius:12,padding:"12px 18px",fontSize:14,fontWeight:600,
            boxShadow:"0 8px 24px rgba(0,0,0,.12)",fontFamily:"inherit" }}>

            <span>{toast.msg}</span>
          </div>
        </div>
      )}
    </div>
    </ThemeContext.Provider>
  );
}

