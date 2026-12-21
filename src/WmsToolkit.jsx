// src/WmsToolkit.jsx — เครื่องมือแก้เคส WMS (ทุกคนใช้ได้) อยู่ในแท็บของ Knowledge Hub
// 1) ตรวจ FFM: วาง message แล้วแยกทีละ AWB + เช็กเลข AWB 8 หลัก / check digit (mod 7)
// 2) SOP: ขั้นตอนมาตรฐานที่ใช้แก้เคสจริง
// 3) SQL template: ใส่เลข AWB แล้วได้ query สำหรับค้น / back up / ลบ พร้อมปุ่มคัดลอก
// ทั้งหมดเป็นข้อมูลในโค้ด ไม่ได้อ่าน/เขียนฐานข้อมูล WMS เอง — query ต้องนำไปรันใน Dataflare

import React, { useMemo, useState } from "react";
import { useTheme } from "./theme.js";

// ───────────────────────── FFM parser ─────────────────────────

// check digit ของ AWB: เลข 7 หลักแรก mod 7 = หลักสุดท้าย
export function awbCheckOk(awb) {
  if (!/^\d{8}$/.test(awb)) return false;
  return Number(awb.slice(0, 7)) % 7 === Number(awb[7]);
}

// เลข AWB ที่ยาวเกิน 8 หลัก → ลองตัดออกทีละหลัก แล้วเก็บตัวที่ผ่าน check digit
function awbCandidates(digits) {
  if (digits.length !== 9) return [];
  const out = new Set();
  for (let i = 0; i < digits.length; i++) {
    const cand = digits.slice(0, i) + digits.slice(i + 1);
    if (awbCheckOk(cand)) out.add(cand);
  }
  return [...out];
}

const AWB_RE = /^(\d{3})-(\d+)([A-Z]{3})([A-Z]{3})\/([TPSDM])(\d+)K([\d.]+)(?:MC([\d.]+))?(?:\/(.*))?$/;

export function parseFFM(raw) {
  const lines = String(raw || "").replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
  const res = { header: null, unloading: [], ulds: [], awbs: [], problems: [], ended: false };
  if (!lines.length) return res;

  if (!/^FFM\/\d+/.test(lines[0])) res.problems.push(`บรรทัดแรกควรขึ้นต้นด้วย FFM/… (ได้ "${lines[0]}")`);
  const h = (lines[1] || "").split("/");
  if (h.length >= 4) {
    res.header = { seq: h[0], flight: h[1], date: h[2], origin: h[3], reg: h[4] || "", extra: h.slice(5).join("/") };
    if (h.length > 5) res.problems.push(`บรรทัดเที่ยวบินมีส่วนต่อท้าย "/${h.slice(5).join("/")}" — ให้หน้างานยืนยันว่าตรงกับต้นฉบับ`);
  } else {
    res.problems.push(`อ่านบรรทัดเที่ยวบินไม่ได้: "${lines[1] || "(ไม่มี)"}" — รูปแบบควรเป็น 1/TG221/27OCT/BKK/HSTEN`);
  }

  let current = null;
  let uld = "BULK";
  for (let i = 2; i < lines.length; i++) {
    const l = lines[i];
    if (l === "LAST" || l === "CONT") { res.ended = l; continue; }
    if (/^[A-Z]{3}$/.test(l)) { res.unloading.push(l); uld = "BULK"; continue; }
    if (/^ULD\//.test(l)) { uld = l.slice(4); res.ulds.push(uld); continue; }
    if (l.startsWith("/") && current) { current.shc.push(...l.slice(1).split("/").filter(Boolean)); continue; }
    const m = l.match(AWB_RE);
    if (m) {
      const [, prefix, awb, orig, dest, code, pcs, wt, vol, nature] = m;
      const issues = [];
      let cands = [];
      if (awb.length !== 8) {
        issues.push(`เลข AWB มี ${awb.length} หลัก (ต้อง 8 หลัก)`);
        cands = awbCandidates(awb);
      } else if (!awbCheckOk(awb)) {
        issues.push(`check digit ไม่ผ่าน (${awb.slice(0, 7)} mod 7 = ${Number(awb.slice(0, 7)) % 7} แต่หลักสุดท้ายคือ ${awb[7]})`);
      }
      current = { line: i + 1, raw: l, prefix, awb, orig, dest, code, pcs: Number(pcs), wt: Number(wt), vol: vol != null ? Number(vol) : null,
        nature: nature || "", shc: [], uld, issues, cands };
      res.awbs.push(current);
      continue;
    }
    if (/^\d{3}-/.test(l)) {
      res.problems.push(`บรรทัด ${i + 1} ดูเหมือนบรรทัด AWB แต่อ่านไม่ได้: "${l}"`);
      current = null;
      continue;
    }
    res.problems.push(`บรรทัด ${i + 1} ไม่รู้จัก: "${l}"`);
  }
  if (!res.ended) res.problems.push("ไม่มีบรรทัด LAST / CONT ปิดท้าย — message อาจไม่ครบ");
  if (!res.awbs.length) res.problems.push("ไม่พบบรรทัด AWB เลย");
  res.awbs.forEach((a) => { if (!a.shc.length) a.issues.push("ไม่มีบรรทัด SHC (/GEN ฯลฯ) ต่อจาก AWB"); });
  return res;
}

// ───────────────────────── SOP ─────────────────────────

// อัปเดต SOP ทุกครั้งที่เคสใหม่สอนอะไรใหม่ — แก้ SOP_UPDATED ด้วย
// when = ใช้เมื่อไหร่ (ภาษาหน้างาน), steps = ทีละขั้น อ้างชื่อปุ่ม/template ในหน้านี้ให้มากที่สุด
const SOP_UPDATED = "21 ธ.ค. 2569";

export const SOPS = [
  {
    key: "rules", title: "📌 กติกาพื้นฐาน (อ่านก่อนแก้อะไร)",
    when: "ทุกเคส",
    steps: [
      "ค้นดูก่อนเสมอ: แท็บ SQL template → ใส่เลข AWB → คัดลอก 'ค้น AWB ขาเข้า' หรือ 'ค้น AWB ขาออก' → วางใน Dataflare → Ctrl+Enter",
      "ดูคอลัมน์ pcs_wt (ชิ้น / กก.) ทุกแถวต้องตรงกัน — แถวไหนไม่ตรง หรือมีแถวเกินมา = จุดที่ต้องแก้",
      "ขาเข้า (Import) = ตารางชื่อ kn_cargo_in_… / ขาออก (Export) = ตารางที่ไม่มี in_ เช่น kn_cargo_bookings",
      "เราทำ breakdown ให้หน้างาน (ดู SOP 'ทำ breakdown ให้หน้างาน') — ส่วน D/O และบิล หน้างานทำเองในโปรแกรม",
      "จะลบอะไร = back up ก่อนเสมอ แล้วเปิดไฟล์เช็กว่าครบ (ดู SOP 'Back up / คืนข้อมูล')",
      "แก้เสร็จ → ค้นซ้ำอีกรอบให้ทุกแถวถูก → บอกหน้างานให้ปิดหน้าจอแล้วเปิดใหม่ (หรือ refresh) แล้วเช็ก",
      "Dataflare: Ctrl+Enter = รันคำสั่ง · ปุ่มดาวน์โหลดมุมขวาล่าง = เซฟผลลัพธ์เป็นไฟล์ · ถ้าพิมพ์แล้วไม่ติด ให้คลิกหน้าต่าง Dataflare ก่อน (อาจถูกย่ออยู่)",
      "แก้เฉพาะ AWB ที่หน้างานเปิดเคสมาเท่านั้น — เจอ AWB อื่นผิดแบบเดียวกันให้แจ้งไว้ แต่ไม่แก้จนกว่าจะมีเคส",
      "ย้าย invoice ไปอีก AWB: ห้ามแก้ awb/prefix ใน handling_ratings ตรงๆ — ให้หน้างานยกเลิก rating เดิมแล้วออก rating + invoice ใหม่ผ่านหน้าจอ",
      "ทำผ่าน AnyDesk (Dataflare ของอีกเครื่อง): ก็ยังต้อง Export back up ก่อนแก้ทุกครั้ง — เซฟไว้ในเครื่องนั้นแล้วจดชื่อไฟล์ไว้ในสรุปเคส",
      "ใช้ Claude ช่วยแก้: ดาวน์โหลด skill 'WMS Support' ในแท็บ 🤖 Claude Skill ไปติดตั้งใน Claude (มีวิธีติดตั้งในแท็บนั้น)",
    ],
  },
  {
    key: "ffm-check", title: "📨 หน้างานส่ง FFM มา — เช็กก่อนทำ",
    when: "ได้ message FFM ใหม่ / หน้างานขอให้ลง AWB จาก FFM",
    steps: [
      "แท็บ 'ตรวจ FFM' → วาง message ทั้งก้อน",
      "ขึ้น ❌ สีแดง (เช่น AWB 9 หลัก, check digit ไม่ผ่าน) → อย่าเพิ่งยิง Postman ส่งกลับหน้างาน บอกให้ชัดว่าผิดตรงไหน เช่น \"เลข AWB 229-826956935 มี 9 หลัก ปกติ 8 หลัก รบกวนเช็กจากเอกสาร AWB\" (ถ้าบอกแค่ 'ขอ message ใหม่' หน้างานจะส่งอันเดิมกลับมา)",
      "ระบบอาจเสนอ 'เลขที่ผ่าน check digit' ให้ — เป็นแค่การเดา ต้องให้หน้างานยืนยันก่อนใช้",
      "ขึ้น ⚠️ บรรทัดเที่ยวบินมีส่วนต่อท้าย → ให้หน้างานยืนยันว่าตรงกับต้นฉบับ",
      "ขึ้น ✅ สีเขียว → ไปต่อ SOP 'ลง AWB ขาเข้าจาก FFM'",
    ],
  },
  {
    key: "ffm", title: "📥 ลง AWB ขาเข้าจาก FFM",
    when: "FFM ผ่านการตรวจแล้ว แต่ AWB ยังไม่มีในระบบ",
    steps: [
      "Postman → wms-message-extraction → FFM → แท็บ Body → ช่อง message วาง FFM ทั้งก้อน → Send (ต้องได้ 200 OK)",
      "JSON ที่ได้มี AWB ทุกใบใน message (API ไม่ได้เช็กว่ามีในระบบแล้วหรือยัง) — เอาไปใช้เฉพาะใบที่ยังไม่มี",
      "SQL template 'ค้น AWB ขาเข้า' ทีละเลข → ใบที่มีผลแล้ว = ข้ามไป",
      "SQL template 'หาเที่ยวบิน' → ใส่เลขเที่ยวบิน (เช่น 221) + วันที่ → ได้ flight id, airline_version และ message/manifest ของเที่ยวนั้น",
      "ถ้าเที่ยวบินมี BULK manifest อยู่แล้ว → ใช้ manifest เดิม ไม่สร้างใหม่ (ไม่งั้นจะมี BULK ซ้ำ 2 อัน)",
      "ข้อมูลที่ต้องสร้างต่อ 1 AWB (ในคำสั่งเดียว): booking → routing (เที่ยวบิน) → booking_flight (เลขเที่ยว, ต้นทาง-ปลายทาง, วันที่) → shipment (manifest, T/P, ชิ้น, กก., ลบ.ม.) → breakdown (ชิ้น/กก./ลบ.ม. จาก shipment, เวลา RCF เดียวกับใบอื่นในเที่ยว) — สถานะ booking และ routing เป็น RCF ทันที",
      "ค้นซ้ำ: ต้องเห็น booking, routing, booking_flight, shipment, breakdown ครบ และสถานะ RCF → แจ้งหน้างานกดรับ D/O → ออกบิลเอง",
    ],
  },
  {
    key: "wrong-awb", title: "🔁 FFM ลง AWB ผิดใบ (ต้องลบใบผิด + ลงใบใหม่)",
    when: "หน้างานบอกว่าของจริงคือ AWB อื่น หรือขอ 'ทำบิล AWB A และ cancel AWB B'",
    steps: [
      "ค้นทั้ง 2 เลขด้วย 'ค้น AWB ขาเข้า' — มักเจอว่าใบผิดมีครบถึง breakdown/D/O แต่ใบที่ถูกไม่มีในระบบเลย",
      "ขอ FFM ฉบับแก้จากหน้างาน (ได้ข้อมูลครบ: ต้นทาง, ชนิดสินค้า, SHC, ลบ.ม.) → ตรวจในแท็บ 'ตรวจ FFM'",
      "ใบผิด → ทำตาม SOP 'ยกเลิก AWB ขาเข้า' (back up ก่อนลบ)",
      "ใบถูก → ทำตาม SOP 'ลง AWB ขาเข้าจาก FFM' โดยใช้ message/manifest เดิมของเที่ยวบิน",
      "ไม่ต้องแก้ข้อความ FFM เก่าใน message ของเที่ยวบิน — ข้อมูลที่ใช้งานจริงอยู่ในตารางอื่นแล้ว",
      "ใบใหม่ลงพร้อม breakdown ในรอบเดียว (สถานะ RCF) แล้วแจ้งหน้างานกดรับ D/O / ออกบิลต่อ",
    ],
  },
  {
    key: "amend-imp", title: "⚖️ แก้จำนวนชิ้น / น้ำหนัก — ขาเข้า (Import)",
    when: "หน้างานแจ้งชิ้น/น้ำหนักผิด งานขาเข้า",
    steps: [
      "ทางลัด: แท็บ '⚖️ แก้น้ำหนัก' → เลือกขาเข้า ใส่ AWB + ค่าที่ถูก → ทำตามขั้นที่ 1–3 (กดคัดลอกไปรันทีละขั้น)",
      "SQL template 'ค้น AWB ขาเข้า' → ดู pcs_wt ทุกแถว",
      "จุดที่ต้องแก้ (ถ้ามี): booking → shipment → breakdown → awb_do (D/O)",
      "ถ้าจำนวนชิ้นเปลี่ยน ลบ.ม. มักต้องแก้ตามด้วย",
      "ถ้า AWB มาแบ่งหลายเที่ยว (มีหลาย shipment / routing หลาย flight) → ตัวช่วยแก้น้ำหนักจะไม่แก้ให้: ดู manifest/D/O ที่หน้างานแนบว่าเป็นของเที่ยวไหน แล้วแก้เฉพาะ shipment + breakdown + awb_do ของเที่ยวนั้น ไม่แก้ booking (booking = ยอดรวมทั้ง AWB) และไม่แตะ shipment ของเที่ยวอื่น",
      "ตัวอย่าง HKT 30/10/2569: 089-01504823 เที่ยว 9C8521/28OCT ลงไว้ 12/304 แต่ของจริง 8/212 อีก 4 ชิ้นมากับ 9C8521/30OCT → แก้ shipment, breakdown, D/O ของ 28OCT เป็น 8/212, booking คง 12/304",
      "ค้นซ้ำให้ทุกแถวตรงกัน แล้วให้หน้างานเปิดหน้าจอใหม่เช็ก",
    ],
  },
  {
    key: "amend-exp", title: "⚖️ แก้จำนวนชิ้น / น้ำหนัก — ขาออก (Export) / Document Details ขึ้นผิด",
    when: "หน้างานแจ้งชิ้น/น้ำหนักผิด งานขาออก หรือหน้า Document Details (Handling and Rating) ขึ้นตัวเลขผิด",
    steps: [
      "ทางลัด: แท็บ '⚖️ แก้น้ำหนัก' → เลือกขาออก ใส่ AWB + ค่าที่ถูก → ทำตามขั้นที่ 1–3 (มีขั้นเช็กแถวคลังซ้ำให้ด้วย)",
      "SQL template 'ค้น AWB ขาออก' → ดู booking, warehouse, shipment, rating",
      "⭐ เช็ก warehouse ก่อน: ถ้ามี 2 แถวค่าเท่ากัน สร้างห่างกันไม่กี่วินาที = กดรับเข้าคลังซ้ำ → ยอดรวมเป็น 2 เท่า (เช่น 1/8 กลายเป็น 2/16) — นี่คือต้นเหตุหลักที่ทำให้ Document Details ขึ้นผิด",
      "แถวซ้ำ: เก็บแถวที่ถูกแก้ล่าสุด (มี updated_at ใหม่กว่า) ลบแถวที่ไม่เคยแก้ — back up ก่อนลบ",
      "shipment ขึ้นยอดผิด → แก้ชิ้น / กก. / ลบ.ม. ให้ตรงของจริง",
      "rating (handling_ratings) ขึ้นยอดผิด → แก้ info_piece / info_weight ได้ แต่ถ้า warehouse ยังซ้ำอยู่ หน้าจอก็ยังผิด",
      "E-Weight Slip (kn_cargo_eweights) มีเลข AWB ด้วย — ถ้าค้นแล้วยังหาที่มาไม่เจอให้ดูตัวนี้",
      "ขาออกไม่มี breakdown / AWB delivery (เป็นของขาเข้าเท่านั้น)",
      "แก้เสร็จ → ค้นซ้ำ → ให้หน้างานปิดหน้า Document Details แล้วเปิดใหม่",
    ],
  },
  {
    key: "no-do", title: "🚫 หน้างานกดรับ D/O ไม่ได้ (Select Shipment ว่าง)",
    when: "หน้า D/O เห็น AWB ในตารางบน แต่ช่อง Select Shipment ว่าง",
    steps: [
      "สาเหตุที่เจอบ่อย: ยังไม่ได้ทำ breakdown — ช่อง Select Shipment แสดงเฉพาะ shipment ที่ breakdown แล้ว",
      "เช็ก: 'ค้น AWB ขาเข้า' → ไม่มีแถว breakdown และสถานะ booking ยังเป็น FFM (ใบที่ทำ D/O ได้จะเป็น RCF)",
      "แก้: ทำ breakdown ให้ (SOP 'ทำ breakdown ให้หน้างาน') แล้วแจ้งหน้างาน refresh หน้า D/O จะมี shipment ให้เลือก",
      "ถ้าทำ breakdown แล้วช่อง Select Shipment ยังว่าง → ขอภาพหน้าจอจากหน้างาน แล้วเช็กสถานะ booking / routing ว่าเป็น RCF แล้วหรือยัง",
    ],
  },
  {
    key: "breakdown", title: "🛠 ทำ breakdown ให้หน้างาน",
    when: "ทำพร้อมกับการเพิ่ม AWB ทุกครั้ง / AWB ที่มีอยู่แล้วแต่ยังไม่มี breakdown (หน้างานกดรับ D/O ไม่ได้)",
    steps: [
      "ใช้ข้อมูลจาก shipment ของ AWB นั้น (ชิ้น / กก. / ลบ.ม.) — ไม่ใช่การนับของจริง ให้หน้างานแจ้งถ้าของจริงไม่ตรง",
      "เวลา RCF: ใช้เวลาเดียวกับ breakdown ของ AWB อื่นในเที่ยวบินเดียวกัน (มาเที่ยวเดียวกัน) — เวลานี้มีผลกับค่าเก็บรักษา",
      "location ใช้ค่าเดียวกับ AWB อื่นในเที่ยว (ปกติ 1)",
      "สร้างแถว breakdown + เปลี่ยนสถานะ booking และ routing จาก FFM เป็น RCF ในคำสั่งเดียว — ส่งเคสให้ admin/dev รัน",
      "ค้นซ้ำ: ต้องเห็นแถว breakdown และสถานะ RCF → แจ้งหน้างาน refresh หน้า D/O แล้วกดรับ D/O / ออกบิลต่อ",
    ],
  },
  {
    key: "cancel", title: "❌ ยกเลิก (cancel) AWB ขาเข้า — back up แล้วลบ",
    when: "หน้างานขอ cancel AWB / AWB ลงผิดใบ",
    steps: [
      "SQL template 'Back up ก่อนลบ AWB ขาเข้า' → คัดลอก → รันใน Dataflare",
      "กดปุ่มดาวน์โหลดมุมขวาล่าง → เลือก JSON → Export → ตั้งชื่อ backup_cancel_AWB_<เลข>_<วันที่>.json (หน้าต่าง Save อาจเด้งไปอีกจอ)",
      "เปิดไฟล์เช็กว่ามีครบทุกแถว (booking, routing, booking_flight, shipment, breakdown, D/O ฯลฯ)",
      "ติ๊ก 'ฉัน back up แล้ว' → คัดลอก 'ลบ AWB ขาเข้า' → รัน — ลบทั้งหมดในคำสั่งเดียว ถ้ามีตารางลูกอื่นค้างจะ error และไม่ลบอะไรเลย",
      "หัว D/O จะถูกลบเฉพาะเมื่อไม่มี AWB อื่นอยู่ใน D/O เดียวกัน",
      "ค้นซ้ำว่าไม่เหลือ — ไม่ต้องแตะ message FFM / manifest ของเที่ยวบิน เพราะ AWB อื่นยังใช้อยู่",
      "ย้ายไฟล์ back up ไปเก็บที่ปลอดภัย (โฟลเดอร์ back up / OneDrive) อย่าทิ้งไว้ใน Downloads",
    ],
  },
  {
    key: "ts", title: "🔀 ทำ T/S (Transhipment / ต่อเครื่อง) ไม่ได้",
    when: "หน้างานแจ้งว่าทำ T/S ของ AWB ขาเข้าไม่ได้",
    steps: [
      "SQL template 'ค้น AWB ขาเข้า' → ดูแถว customer (ข้อมูลจาก kn_cargo_in_booking_customers)",
      "AWB ต้องมี customer ครบ 3 แถว: 1 Consignee · 2 Agent · 3 Shipper (ช่อง pcs_wt ของแถว customer จะแสดง type ในวงเล็บ เช่น [Consignee])",
      "เช็กการสะกด type ด้วย — ในระบบมีแถวที่สะกดผิด/มีช่องว่างท้าย เช่น [Consigee], [Agents], [Agent ] และแถวที่ไม่มี type เลย ถือว่าไม่ครบ ต้องแก้ให้เป็น Consignee / Agent / Shipper ตรงตัว",
      "ขาดแถวไหน หรือมีไม่ครบ 3 = ต้นเหตุที่ทำ T/S ไม่ได้ → ส่งเคสให้ admin/dev เพิ่มแถวที่ขาด (ดูรูปแบบจาก AWB อื่นที่ทำ T/S ผ่าน)",
      "เพิ่มครบแล้ว → ค้นซ้ำให้เห็นครบ 3 แถว → ให้หน้างานลองทำ T/S อีกครั้ง",
    ],
  },
  {
    key: "awb-no", title: "🔢 แก้เลข AWB (Amendment MAWB No.)",
    when: "หน้างานขอเปลี่ยนเลข AWB จากเลขเดิมเป็นเลขใหม่",
    steps: [
      "เช็กเลขใหม่ในแท็บ 'ตรวจ FFM' หรือคำนวณเอง: 7 หลักแรก หาร 7 เศษต้องเท่ากับหลักสุดท้าย — เลขเดิมที่ผิดมักไม่ผ่าน check digit",
      "SQL template 'ค้น AWB ขาเข้า/ขาออก' ด้วยเลขใหม่ → ต้องไม่เจอ (ถ้าเจอ = มีใบนี้อยู่แล้ว ห้ามเปลี่ยนทับ ต้องคุยก่อน)",
      "เลข AWB เก็บอยู่ที่ booking (kn_cargo_in_bookings / kn_cargo_bookings) ที่เดียว — routing, shipment, breakdown, D/O ผูกด้วย booking_id แก้ booking แล้วเปลี่ยนตามเอง",
      "ที่อื่นที่มีเลข AWB: imp_messages (FFM ดิบ) และ message_centers (ประวัติ FSU ที่ระบบสร้าง) — ปกติไม่แก้ เก็บเป็นประวัติ",
      "Back up แถว booking (+ message_centers ถ้ามี) เป็นไฟล์ก่อน",
      "แก้ awb ใน booking แถวเดียว ใส่เงื่อนไขเลขเดิมใน WHERE และกันเลขใหม่ซ้ำ (NOT EXISTS) — ส่งเคสให้ admin/dev รัน",
      "ค้นซ้ำด้วยเลขใหม่: ต้องเห็น booking, routing, shipment, breakdown, D/O ครบ และค้นเลขเดิมใน booking ต้องไม่เจอ",
      "ถ้าระบบส่ง FSU เลขเดิมไปสายการบินแล้ว → แจ้งหน้างาน/สายการบินเอง แก้ในฐานข้อมูลเราไม่ได้",
    ],
  },
  {
    key: "partial", title: "✂️ Partial Shipment — ย้าย AWB ไปเที่ยวบินอื่น",
    when: "เคส Partial Shipment / ของมาไม่ครบหรือต้องย้ายไปลงอีกเที่ยวบิน",
    steps: [
      "SQL template 'หาเที่ยวบิน' → ใส่เลขเที่ยวบินปลายทางที่ต้องการย้ายไป + วันที่ → จด flight id ของเที่ยวนั้น",
      "SQL template 'ค้น AWB ขาเข้า' (หรือขาออก) → ดูแถว routing ว่าตอนนี้ผูกกับ flight ไหนอยู่",
      "วิธีแก้: นำ flight_id ของเที่ยวที่ต้องการย้ายไป มาเปลี่ยนที่ routing ของ AWB นั้น",
      "ค้นซ้ำให้ routing ชี้ไปเที่ยวบินใหม่แล้ว → ให้หน้างานเปิดหน้าจอเช็ก",
      "ขาออกที่ split แล้ว: ย้ายเฉพาะ routing ของตัว Newest (ที่ยังไม่มี shipment) · อย่าย้ายใบ pre-manifest (preman_histories) ของเที่ยวเดิมไปด้วย เพราะใบเดียวมี AWB อื่นปนอยู่ — ให้หน้างานทำ Pre-Manifest ใหม่ในเที่ยวใหม่",
      "ตัวอย่าง 235-91695951 TK173 22NOV → 23NOV (23/11/2569): Newest 225684 (33/356) ย้าย routing 308615 อย่างเดียว · ใบ PM26111745/49/50 มี AWB อื่น 5–7 ใบ ไม่แตะ",
      "ก่อนย้าย เช็กยอดคลังของตัวที่จะย้าย = ยอดรวม AWB − shipment ที่บินไปแล้ว · ถ้าตอนกด Partial ใส่ยอดผิด (ไม่ตรงกับที่หน้างานแจ้ง) แก้ booking_warehouses ของตัวนั้นให้เท่ายอดที่เหลือ ปริมาตรคิดตามสัดส่วนยอดเต็ม (เคส 703-13168864 24/232 → 54/520, 555-21014350 2/183 → 14/1333)",
      "ส่วนที่เหลืออาจอยู่ที่ตัวแม่ (Splited) ไม่ใช่ Newest — เช่น มีคนกด Re-route ตัวแม่ไปเที่ยวผิด → ย้อน routing ของตัวแม่กลับ (เคส 235-01017424 TK167 → TK173/03DEC)",
      "เที่ยวปลายทางต้องยังไม่ departed (dep_at ว่าง) · เที่ยวเดิมมักถูกกด departed ไปแล้วโดยไม่มีของส่วนนี้ ไม่ต้องแก้เที่ยวเดิม",
      "Split กลับด้าน (ตัวที่ไม่มี shipment ค้างเที่ยวเก่าที่ออกแล้ว = 'บิลซ้ำ' ส่วนตัวที่มี shipment ไปผูกเที่ยวใหม่): ย้ายตัวไม่มี shipment ไปเที่ยวใหม่ + แก้คลังเป็นยอดที่เหลือ และย้ายตัวที่มี shipment กลับเที่ยวที่บินจริง (flight_id ใน shipment) — ไม่ต้องลบอะไร (เคส 555-21114295 SU285/14DEC → SU279/15DEC, 15/12/2569)",
      "หน้างานหา LPS (ส่วนที่เหลือ) ในหน้า Partial ไม่เจอ ทั้งที่ FPS ถูกแล้ว: ล้าง split_status ของตัวแม่ (booking ที่เป็น 'Splited') เป็น NULL แล้วให้หน้างานทำ Partial ใหม่เอง — ไม่ต้องแก้ shipment / manifest / mvt_status เอง (พี่บิวแนะนำ, เคส 607-56821936 EY417/15DEC → EY415/16DEC, 16/12/2569)",
      "ผู้ช่วย AI ทำ SQL ชุดนี้ให้ได้: ภาพรวม AWB → back up → ย้าย routing / แก้ยอดคลัง (มีค่าเดิมกันแก้ผิด + SQL ย้อนกลับ)",
      "ที่มา: บทความ 'WMS Partial Shipment' ใน Knowledge Hub (Sayan, 13/9/2569)",
    ],
  },
  {
    key: "reopen", title: "🔓 กด Re-Open Flight (ขาออก) ไม่ได้",
    when: "หน้างานปิด manifest ไปแล้ว อยากเปิดเที่ยวบินใหม่ แต่กดปุ่ม RE-OPEN FLIGHT ไม่ได้",
    steps: [
      "สาเหตุ (ผู้พัฒนายืนยัน): shipment ในเที่ยวบินนั้นมีสถานะไม่เท่ากัน ระบบเลยไม่ยอมให้ Re-Open",
      "หา flight id: ค้นตาราง kn_cargo_flights ด้วย airline_prefix + flight_no + วันที่ (std เก็บเป็นเวลา UTC = เวลาไทยลบ 7 ชม.)",
      "ดูทุก booking ในเที่ยวบิน: SELECT b.id, b.prefix||'-'||b.awb, b.piece, b.mvt_status, b.split_status, (SELECT count(*) FROM aotga.kn_cargo_shipments s WHERE s.booking_id=b.id) AS ships FROM aotga.kn_cargo_bookings b JOIN aotga.kn_cargo_booking_routings r ON r.booking_id=b.id WHERE r.flight_id=<flight_id>;",
      "มองหาตัวที่แปลก: สถานะ (mvt_status) ไม่เหมือนเพื่อน หรือเป็น MAN แต่ไม่มี shipment (ships = 0) — มักเป็น booking ที่ split แล้วค้าง (split_status = Newest) โดยของจริงบินไปอีกเที่ยวแล้ว",
      "เช็ก AWB เดียวกันซ้ำ: booking อีกอัน (split_status = Spited) ผูกกับเที่ยวไหน, สถานะ DEP แล้วหรือยัง",
      "ตัวอย่างเคส HKT-202610095: SU279/28OCT — AWB 555-19885714 มี 2 booking: ตัวจริงบินไปกับ SU285 (DEP) ส่วนตัว Newest ค้างที่ SU279 เป็น MAN แต่ไม่มี shipment",
      "การแก้: ส่งให้ผู้พัฒนา (dev) แก้สถานะให้ตรงกัน — เคสนี้ dev เป็นคนแก้ ไม่ได้แก้เอง ถ้าจะแก้เองต้อง back up ก่อนทุกครั้ง",
      "หลังแก้ ให้หน้างานลองกด Re-Open อีกครั้ง",
    ],
  },
  {
    key: "dup-ex", title: "👯 AWB ขาออกมี booking ซ้ำ / Total of AWB เกิน",
    when: "หน้างานแจ้ง AWB ขาออกขึ้นซ้ำ 2 record หรือ Total of AWB ในเที่ยวบินมากกว่าจริง",
    steps: [
      "ค้นทุก booking ของ AWB: kn_cargo_bookings (prefix + awb) — ดู mvt_status, split_status, ref_split, created_at, จำนวน shipment / warehouse ของแต่ละอัน",
      "แบบที่ 1 — กดบันทึกซ้ำ (created_at วินาทีเดียวกัน): ตัวจริงมี shipment / DEP แล้ว ตัวซ้ำเป็น ACC ไม่มี shipment → back up แล้วลบตัวซ้ำ (เคส 176-65399740 EK397/29OCT, 30/10/2569)",
      "แบบที่ 2 — ของ transit มา 2 ล็อต + split: เที่ยวเดียวกันมี AWB เดียวกัน 2 booking (Newest จาก split + booking ใหม่ของล็อต 2) → รวมเป็น booking เดียว: แก้ shipment ของตัวที่เก็บให้เป็นยอดรวม, ย้าย warehouse มา, ลบ shipment / routing / booking flight / customers / preman ของอีกตัว (เคส 807-39165114 AK827/29OCT)",
      "เก็บตัวที่อยู่ในสาย split ไว้ (ref_split ชี้ไป booking เดิม) อย่าลบตัว Newest ถ้ามีตัวอื่นชี้มา",
      "ตารางลูกของ booking ขาออกที่ต้องลบตามก่อนลบ booking: booking_routings, booking_flights, booking_customers, booking_dimensions, booking_warehouses, preman_history_details, re_routing_histories, (shipments ถ้ามี)",
      "ถ้าลบ booking แล้ว error foreign key จาก kn_cargo_transit_history_details (to_out_booking_id) = เป็นของ transit — ต้องให้ประวัตินั้นชี้ไป booking ที่เก็บไว้ก่อน หรือปล่อย booking ไว้แบบไม่มี routing (ไม่กระทบ Total)",
      "ไม่ต้องลบ message_centers (ประวัติ FSU) แต่ใส่ไว้ในไฟล์ back up ด้วย · rating / e-weight ผูกกับเลข AWB ไม่ต้องแตะ",
      "Back up ทุกแถวเป็น JSON ก่อนทุกครั้ง แล้วค้นซ้ำว่าเที่ยวบินเหลือจำนวน AWB ถูกต้อง",
      "ตัวอย่าง 881-26564020 DE2369/14DEC (14/12/2569): Newest 231340 (81/739) + 20 ชิ้นล็อต 2 มี booking ซ้ำ 2 ใบ (231339 ที่ 13DEC, 231525 จาก T/S) → แก้คลัง 231340 เป็น 101/919, ย้าย transit_history_details 29908 ให้ชี้ 231340, ลบ 231339 + 231525 พร้อมลูก ในคำสั่งเดียว",
    ],
  },
  {
    key: "do-blank", title: "📄 หน้า D/O ไม่ขึ้นข้อมูล (ขาเข้า)",
    when: "หน้างานออก D/O แล้วหน้า D/O ว่าง / ไม่ขึ้นข้อมูลผู้รับ",
    steps: [
      "ค้น AWB ขาเข้า → ดูแถว customer: ต้องมี 3 แถวที่มี type ครบ Shipper / Consignee / Agent",
      "ถ้าแถวไหน type ว่าง (NULL) = ต้นเหตุ — แม้ FWB จะมี CNE ระบบอาจไม่ได้ใส่ type ให้",
      "แก้: kn_cargo_in_booking_customers ใส่ type ให้แถวที่ว่าง (Consignee / Agent) ให้ครบ 3 แบบ",
      "ตัวอย่าง 018-93076944 HO1369/01NOV (1/11/2569): 196645 Shipper, 196646 → Agent, 196647 → Consignee แล้วหน้า D/O ขึ้น",
      "AWB อื่นในเที่ยวเดียวกันอาจเป็นแบบเดียวกัน — แต่แก้เฉพาะ AWB ที่หน้างานเปิดเคสมาเท่านั้น",
      "ให้หน้างานเปิดหน้า D/O ใหม่เช็ก",
    ],
  },
  {
    key: "clear-flight", title: "🧹 ล้างไฟลท์ขาเข้า (ลบทุกอย่างเพื่อ import ใหม่)",
    when: "หน้างานขอ 'ล้างไฟลท์' — ต้องการลบข้อมูลทั้งเที่ยวบินแล้ว import FFM/FWB ใหม่",
    steps: [
      "หา flight_id จาก kn_cargo_flights (std เป็น UTC = เวลาไทย −7 ชม.) — แถวเที่ยวบินเองไม่ต้องลบ",
      "ดูว่ามี booking ไหนผูกเที่ยวอื่นด้วยไหม (routing มากกว่า 1 เที่ยว) — ถ้ามี ห้ามลบ booking นั้น ให้ถามก่อน",
      "Back up ทุกแถวเป็น JSON (1 query รวมทุกตาราง: tbl, id, to_jsonb) → Export → เปิดไฟล์เช็กจำนวนแถว",
      "ลบในคำสั่งเดียว ลูกก่อนแม่: notifications → in_awb_delivery_orders → in_delivery_orders (flight_id) → in_breakdowns → in_shipments → in_booking_hawb_customers / hawb_dimensions → in_booking_hawbs → in_booking_customers → in_booking_flights → in_booking_routings → in_bookings → in_manifests → imp_messages (flight_id)",
      "ถ้า error foreign key = ยังมีตารางลูกที่ไม่ได้ลบ → ระบบยกเลิกทั้งคำสั่ง ไม่มีอะไรหาย → เพิ่มตารางนั้นใน back up + คำสั่งลบ แล้วรันใหม่",
      "ไม่ลบ message_centers (ประวัติ FSU) แต่ใส่ไว้ในไฟล์ back up",
      "ค้นซ้ำ: imp_messages / routing / D/O ของ flight_id ต้องเป็น 0 → แจ้งหน้างาน import ใหม่ได้",
      "ตัวอย่าง HO1369/01NOV (flight 744478, 1/11/2569): back up 88 แถว ลบ 61 แถว (3 booking, 9 D/O, 5 message)",
    ],
  },
  {
    key: "msg-postman", title: "📨 อัปเดต HAWB / ข้อมูลจาก message (FHL · FWB · FFM · FSU) ด้วย Postman",
    when: "หน้างานส่ง message มาให้อัปเดต (เช่น 'รบกวนอัพเดท HAWB') แต่ข้อมูลมีอยู่แล้ว / ออก D/O ไปแล้ว import ทับไม่ได้",
    steps: [
      "เปิด Postman → collection 'wms-message-extraction' → เลือก request ตามชนิด message (FHL / FWB / FFM / FSU)",
      "แท็บ Body (x-www-form-urlencoded): ใส่ message ที่หน้างานส่งมาในช่อง message และตั้ง cargoType = import หรือ export → กด Send",
      "ผลที่ได้คือ JSON แยกตามตาราง เช่น kn_cargo_in_booking_hawbs, kn_cargo_in_booking_hawb_customers — Postman แค่แปลง message ไม่ได้เขียนลงฐานข้อมูล",
      "ค้นข้อมูลปัจจุบันใน Dataflare แล้วเทียบกับ JSON ทีละช่อง → แก้เฉพาะช่องที่ต่าง (ค่าเดียวที่รู้ค่าเดิมไม่ต้อง back up ไฟล์ · หลายแถว / ลบ ต้อง back up ก่อน)",
      "ตัวอย่าง 105-58514433 AY151/08NOV, HAWB 2611601050 (8/11/2569): ต่างกันแค่ SLAC → แก้ kn_cargo_in_booking_hawbs.slac = '3' ค่าเดียว",
    ],
  },
  {
    key: "split-newest", title: "🧩 Split แล้วส่วนที่เหลือ (Newest) ขึ้น Cancelled / ยอดผิด — Pre-Man / Manifest ไม่ได้",
    when: "หน้า Booking List ของเที่ยวบินใหม่ AWB ขึ้นจุดสีส้ม (Cancelled) หรือยอดคลังของส่วนที่เหลือไม่ตรง",
    steps: [
      "ค้นทุก booking ของ AWB (ขาออก): ดู split_status (Splited / Newest), ref_split, is_active, routing, shipment, booking_warehouses",
      "ยอดที่เหลือ = ยอดรวม AWB − shipment ที่บินไปแล้ว · booking ตัว Newest ต้องมีแถวคลัง (booking_warehouses) แถวเดียวเท่ากับยอดที่เหลือ — ถ้ามีหลายแถว back up แล้วแก้ให้เหลือแถวเดียว",
      "จุดสีส้ม = is_active = false ที่ตัว Newest → แก้ kn_cargo_bookings.is_active = true (ค่าเดียว ย้อนกลับได้) · ตัวต้นสาย (Splited) ไม่ต้องแตะ",
      "ตัวอย่าง 703-13168971 G9688 → G9715/08NOV (8/11/2569): booking 222558 คลังมี 20/200 + 128/1275 → แก้เหลือ 83/827 และ is_active → true",
    ],
  },
  {
    key: "flight-date", title: "📅 ขาออก: เที่ยวบินลงวันผิด / ขอย้ายไปเที่ยวบินวันที่ไม่มีในระบบ",
    when: "หน้างานขอ re-route ไปวันที่ย้อนหลังหรือวันที่ไม่มีเที่ยวบินในระบบ",
    steps: [
      "หาเที่ยวบินในช่วงวันที่ — ถ้าไม่มีวันที่ขอ ดู created_at / dep_at / FBL ของเที่ยวบินเดิม: ถ้าสร้างและกด departed ในวันอื่น = ตอนสร้างเที่ยวบินใส่วันผิด",
      "เช็กว่าเที่ยวบินนั้นมี AWB อื่นปนอยู่ไหม — แก้เฉพาะ AWB ที่เปิดเคสมา อย่าเปลี่ยนวันของทั้งเที่ยวบินถ้ามี AWB อื่น",
      "สร้างเที่ยวบินใหม่โดย copy แถวเดิมใน kn_cargo_flights (แก้ std/sta, ไม่ใส่ atd/ata/dep_at ให้หน้างาน manifest เอง)",
      "back up ก่อน แล้วย้ายของ AWB นั้นไปเที่ยวใหม่: routing, eweights, handling_ratings (flight_id), preman_histories ที่มีแค่ AWB นี้ · ลบ shipment ออกจาก manifest เดิม · booking mvt_status → PRE-MAN",
      "ตัวอย่าง 829-05315741 PG274 08NOV → 01NOV (8/11/2569): สร้าง flight 780038 · 829-05305355 ที่อยู่เที่ยวเดียวกันไม่แตะ",
      "อีกแบบ: AWB ที่บินไปนานแล้วโผล่วันใหม่ = มีคนแก้วันที่ของเที่ยว ad-hoc เก่าเพื่อเอามาใช้ซ้ำ → ดู updated_at / updated_by ของ kn_cargo_flights · ถ้าเที่ยวนั้นมีแค่ AWB เก่า ให้เลื่อน std/sta/atd กลับ (เช่น − interval '9 days') · แนะนำหน้างานสร้างเที่ยว ad-hoc ใหม่แทนการแก้วันที่ (เคส 829-05320033 PG274 06DEC → 27NOV, 6/12/2569)",
    ],
  },
  {
    key: "rating-airport", title: "💥 หน้า Handling & Rating ขึ้น Something Wrong ทันทีที่ใส่ AWB",
    when: "ใส่ Prefix / AWB / Inbound แล้ว error ทันที (ช่อง Flight ยังไม่ขึ้นให้เลือก) ทั้งที่ shipment / breakdown / D/O ครบ",
    steps: [
      "ค้น booking ของ AWB แล้วดู origin / destination — มักเป็นรหัสเมือง (เช่น STO = Stockholm) ไม่ใช่รหัสสนามบินจริง (ARN)",
      "เช็กว่ารหัสนั้นมีในตารางสนามบินกลางไหม: SELECT * FROM aotga_center.kn_cargo_airports WHERE code IN ('<origin>', '<destination>'); (ตาราง aotga.kn_cargo_airports_temp เป็นแค่สำเนา)",
      "ถ้าไม่มี = สาเหตุ → ส่งผู้พัฒนาเพิ่มรหัสสนามบิน/เมืองนั้นเข้าระบบ (อย่าเพิ่มเอง เป็นข้อมูลกลางของทุกสถานี) แล้วให้หน้างานลองใหม่",
      "ไม่ใช่สาเหตุ (ตรวจแล้วตัดออกได้): Agent ผูกลูกค้า AOTGA, ไม่มี FWB / charge code, เวลา std อยู่หลัง sta",
      "ตัวอย่าง 630-08045973 DK2576/31OCT (8/11/2569): origin STO ไม่มีในระบบ → ผู้พัฒนาเพิ่ม STO แล้วออกบิลได้",
    ],
  },
  {
    key: "ts-no-newest", title: "🧩 T/S แล้วขึ้นเครื่องไม่ครบ แต่ระบบไม่แยก Newest — ส่วนที่ค้างเลือกเข้าเที่ยวใหม่ไม่ได้",
    when: "หน้างานขอ transit ของที่ค้าง (เช่น ล็อตที่มาอีกเที่ยว) ไปเที่ยวใหม่ แต่ booking ขาออกเป็น DEP ไปทั้งใบแล้ว",
    steps: [
      "ค้น booking ขาออก (kn_cargo_bookings ที่ ref_transhipment = booking ขาเข้า): ถ้ามีใบเดียว, split_status ว่าง, เป็น DEP แต่ booking_warehouses มีหลายแถว (เช่น 155 + 9) และ shipment ใน manifest มีแค่บางส่วน = ระบบไม่ได้แยกส่วนที่ค้าง",
      "Back up ทุกแถวของ AWB เป็น JSON ก่อน (booking, routing, warehouses, customers, booking_flights, shipment)",
      "แยกเองในคำสั่งเดียว (แบบเดียวกับที่ระบบทำตอน Partial): ① booking เดิม split_status = 'Splited' ② สร้าง booking ใหม่ copy จากเดิม: split_status = 'Newest', ref_split = id เดิม, ref_group / ref_transhipment เหมือนเดิม, mvt_status = 'PRE-MAN' ③ routing ใหม่ไปเที่ยวที่หน้างานขอ ④ copy แถว booking_warehouses เฉพาะส่วนที่ค้าง ⑤ copy booking_customers 3 แถว และ booking_flights",
      "ไม่แตะ: shipment / manifest ของเที่ยวที่บินไปแล้ว, booking ขาเข้า, transit_histories / PDF TFD เดิม",
      "ให้หน้างานปิดหน้าจอเปิดใหม่ แล้ว Manifest เข้าเที่ยวใหม่ · ย้อนกลับ: ลบแถวที่สร้าง แล้วตั้ง split_status เดิมกลับเป็นว่าง",
      "ตัวอย่าง 514-11986332 (27/11/2569): T/S ไป G9715/26NOV บินไป 155 ชิ้น ค้าง 9/111.76 → สร้าง Newest 227376 ผูก G9688/27NOV → หน้างาน Manifest ได้ บินไปแล้ว (DEP)",
      "ยอดที่ย้าย = ยอดใน booking_warehouses − ผลรวม shipment ที่บินไปแล้วทุกตัว (ใบเดียวอาจมีหลาย shipment) → เทียบกับยอดที่หน้างานแจ้ง ถ้าไม่ตรงถามก่อน",
      "booking เดิมอาจยังเป็น RCT (ไม่ใช่ DEP) ถ้าเที่ยวบินเพิ่งกด departed — ระบบจะอัปเดตเป็น DEP เอง ไม่ต้องแก้สถานะ",
      "หลาย AWB ในเคสเดียว: แยกทั้งหมดในคำสั่งเดียวได้ (ใช้ ref_split ผูก Newest กลับไปหาใบเดิม) แล้วค้นซ้ำว่าทุกใบได้ Newest 1 ใบ ยอดถูก",
      "ก่อนและหลังแก้ เช็กว่ามีคนทำซ้ำไหม: AWB ต้องมี booking แค่ใบเดิม + Newest 1 ใบ และมี routing เข้าเที่ยวใหม่ใบเดียว · บอกหน้างานอย่ากด Partial ในหน้าจอซ้ำ",
      "ตัวอย่าง 619 × 5 AWB SU279 → SU285/28NOV (28/11/2569): 10961845 58/1189, 10962195 12/228, 10959955 73/1108, 10962416 17/140, 10961705 3/519 · booking เดิมเป็น RCT ตอนแก้ แล้วกลายเป็น DEP ทีหลัง",
    ],
  },
  {
    key: "ts-departed", title: "🛫 T/S ไปเที่ยวบินที่ออกไปแล้ว (เลือกในหน้าจอไม่ได้)",
    when: "ของต่อเครื่องไปเที่ยวที่ departed แล้ว หน้างานเลือกเที่ยวนั้นใน T/S ไม่ได้",
    steps: [
      "ให้หน้างานทำ T/S ไปเที่ยวที่ยังไม่ออก (เที่ยวไหนก็ได้ของสายการบินเดียวกัน) ก่อน — ระบบจะสร้าง booking ขาออก, transit_histories (เลข TFD + PDF), transit_history_details และตั้งสถานะ TFD ให้เอง",
      "แล้วเราย้ายไปเที่ยวที่ถูก: แก้ routing.flight_id ของ booking ขาออก และ transit_histories.to_flight เป็น flight id ที่ต้องการ (back up ค่าเดิมก่อน)",
      "PDF ใบ TFD จะยังพิมพ์เที่ยวเดิมอยู่ (สร้างไว้ตอนทำ T/S) — ถ้าหน้างานต้องใช้ PDF ที่ถูก ให้แจ้งผู้พัฒนา",
      "ตัวอย่าง 607-53940320 (8/11/2569): หน้างาน T/S ไป EY411/08NOV → ย้าย routing 304479 และ transit_histories 18762 ไป EY411/01NOV (744189)",
    ],
  },
  {
    key: "ts-dest", title: "🏷 แก้ปลายทาง (destination) ของ AWB ที่ทำ T/S แล้ว",
    when: "หน้างานขอแก้ปลายทาง เช่น ALT → ATL ของ AWB ที่มีทั้งขาเข้าและขาออก",
    steps: [
      "เช็กก่อนว่ารหัสใหม่มีใน aotga_center.kn_cargo_airports (ไม่งั้นหน้า Handling & Rating จะ Something Wrong)",
      "ค้นทุกตารางที่มีคอลัมน์ awb + ตารางลูกของ booking ทั้งขาเข้า/ขาออก แล้วหาแถวที่ destination เป็นค่าเดิม — ระวัง AWB เลขเดียวกันคนละ prefix (ใส่ prefix ทุกครั้ง)",
      "จุดที่เจอ: kn_cargo_bookings (ขาออก), kn_cargo_preman_history_details, kn_cargo_pretransit_history_details, kn_cargo_transit_history_details, kn_cargo_in_bookings, kn_cargo_in_shipments (ทุก shipment ของ booking ขาเข้า)",
      "Back up แล้วแก้ทุกจุดในคำสั่งเดียว ใส่ WHERE destination = ค่าเดิม · ค้นซ้ำต้องไม่เหลือค่าเดิม",
      "ไม่แก้ message_centers (FSU ที่ส่งไปแล้ว) — แก้ใน DB ไม่ทำให้ส่งใหม่ ถ้าต้องส่ง message ใหม่ให้หน้างานส่งจากหน้าจอ",
      "ตัวอย่าง 235-01014974 KTI → TK173 (16/11/2569): ALT → ATL แก้ 9 แถว (booking 224464, preman 280009, pretransit 29193, transit 28813, in_booking 213150, in_shipments 4 แถว)",
    ],
  },
  {
    key: "ffm-missing-awb", title: "🕳 AWB อยู่ใน FFM แต่หายจากระบบ / ขอเพิ่ม AWB ที่ FFM ไม่มี",
    when: "หน้างานขอ 'เพิ่ม AWB' เข้าเที่ยวที่ import FFM ไปแล้ว",
    steps: [
      "ค้นทุกตารางด้วยเลข AWB + ค้น imp_messages ที่ message มีเลขนี้ (ไม่ต้องจำกัดเที่ยว) + ดู FFM ของเที่ยวว่ามี AWB นี้ไหม",
      "แบบที่ 1 — FFM มีใบนี้ แต่ booking หายไป: ถ้ามี NFD/AWD ใน message_centers (มี booking_id เดิม) และเลข shipment ใน manifest เรียงข้ามไปหนึ่งเลข = เคยลงแล้วถูกลบทีหลัง → ลงใหม่ใน manifest เดิม และแจ้งหน้างานว่าเคยมีคนลบ (เคส 160-18065596 CX787/20NOV, 23/11/2569)",
      "แบบที่ 2 — FFM ไม่มีใบนี้: วันที่ในเคสกับใน FWB (FLT/...) อาจไม่ตรงกัน → ให้หน้างานยืนยันวันก่อน แล้วลงใน manifest BULK เดิมของเที่ยว (เคส 089-01515662 9C8521/13NOV, 15/11/2569)",
      "ส่ง FWB (+ FHL ถ้ามี) เข้า Postman ก่อนทุกครั้ง แล้วลงตาม JSON: booking, routing, booking_flight, shipment, breakdown (เวลา RCF เดียวกับใบอื่นในเที่ยว), in_accountings (บรรทัด ACC), customer 3 แถว, HAWB + customer ของ HAWB",
      "ปริมาตร (cbm) ไม่มีใน FWB → ใช้ MC ในบรรทัด FFM / บรรทัดที่หน้างานแปะมา (เช่น T24K211.0MC2 = 2 ลบ.ม.) · ชนิดสินค้า / SHC ดูจากบรรทัด FFM",
      "AGT// ว่าง: Postman จะหยิบบรรทัด SSR มาใส่เป็นชื่อ Agent — ห้ามใช้ ให้สร้าง Agent เป็นแถวว่าง (agent_code '' / customer_name '') แบบที่ระบบทำกับ AWB อื่น",
      "airline_version_id, destination_name ฯลฯ copy จาก AWB อื่นในเที่ยวเดียวกัน",
    ],
  },
  {
    key: "imp-move-flight", title: "🔀 ย้าย AWB ขาเข้าข้ามเที่ยวที่มี breakdown / D/O แล้ว",
    when: "หน้างานขอย้าย AWB ขาเข้าไปอีกวัน/อีกเที่ยว แต่ทำ breakdown หรือออก D/O ไปแล้ว",
    steps: [
      "ค้นทั้ง 2 เที่ยว: routing, shipment, breakdown, in_awb_delivery_orders, in_delivery_orders (flight_id), booking_flights — บางครั้ง FFM ของเที่ยวใหม่สร้าง shipment / routing ไว้แล้ว",
      "Back up ทุกแถวก่อน",
      "ย้าย breakdown ไปผูก shipment ของเที่ยวใหม่ · แก้ flight_id ที่หัว D/O (in_delivery_orders) · แก้ flight_date ใน in_booking_flights · routing เที่ยวใหม่ mvt_status = RCF · ลบ shipment / routing ของเที่ยวเดิม",
      "ตัวอย่าง 999-97403585 CA821 11NOV → 12NOV (12/11/2569): breakdown 220018 → shipment 246572, D/O 168567 → flight 747978, ลบ shipment 246160 และ routing 224162",
      "ถ้าเที่ยวใหม่ไม่มี shipment ของ AWB นี้ (FFM เที่ยวใหม่ไม่ได้สร้างให้): ไม่ต้องลบอะไร — ย้าย shipment เดิมไป manifest ของเที่ยวใหม่ (in_shipments.manifest_id → manifest ของ FFM เที่ยวใหม่ หาได้จาก imp_messages.flight_id → in_manifests.imp_msg_id) breakdown ผูก shipment อยู่แล้วจะตามไปเอง + แก้ flight_date ใน in_booking_flights · ถ้า D/O ถูกลบไปแล้วให้หน้างานออกใหม่ (เคส 217-09728154 TG201 19DEC → 20DEC, 21/12/2569: shipment 256839 manifest 117246 → 117343, booking_flights 287895 → 2026-12-20)",
      "ระวัง: บางครั้งหน้างานย้าย routing เองไปแล้วแต่ยังไม่ครบ — routing ถูกแต่ shipment/manifest และ booking_flights ยังเป็นเที่ยวเดิม บิลจะยังโผล่ใน breakdown เที่ยวเดิม",
    ],
  },
  {
    key: "receipt-wrong-row", title: "🧾 ใบเสร็จ (Receipt) ออกผิดแถว — ขอย้ายไปคู่กับ Invoice อื่น",
    when: "หน้างานขอย้าย RECEIPT: REHC… ไปคู่กับ INVOICE: INHC… (ส่วนใหญ่กดออกใบเสร็จต่อกันหลายใบแล้วไปโดนแถวผิด)",
    steps: [
      "ตาราง: kn_cargo_handling_ratings (1 แถว = 1 invoice มี invoice_no, reciept_no (สะกดแบบนี้), receipt_dt, receipt_org_url = PDF) · kn_cargo_handling_invoice_histories (hist_type 'invoice' / 'reciept') · kn_cargo_handling_invoices",
      "ค้น (อ่านอย่างเดียว): handling_ratings WHERE invoice_no = '<INHC>' OR reciept_no = '<REHC>' OR (prefix, awb) ของ AWB ในเคส + histories ของ rating เหล่านั้น → ดูว่าใบเสร็จไปอยู่แถวไหน (มักเป็นคนละ AWB ลูกค้าเดียวกัน) และแถวที่ถูกยังไม่มีใบเสร็จ",
      "Export JSON เก็บไว้ แล้วส่งผู้พัฒนา (พี่บิว) — อย่าย้ายเอง: PDF ใบเสร็จสร้างจากแถวเดิม (AWB / ยอดของแถวผิด) ต้อง gen PDF ใหม่ ซึ่งทำใน Dataflare ไม่ได้",
      "สิ่งที่ผู้พัฒนาทำ: ใส่ reciept_no + receipt_dt เดิมให้แถวที่ถูก พร้อม gen PDF ใหม่ (receipt_org_url ใหม่) · ล้างฟิลด์ใบเสร็จออกจากแถวผิด · เพิ่ม history แถวใหม่ hist_type 'reciept' ชี้แถวที่ถูก (history แถวเดิมไม่ได้แก้/ลบ)",
      "หลังผู้พัฒนาแก้ ค้นซ้ำ: เลข REHC ต้องอยู่ที่แถวที่ถูกแถวเดียว · AWB ของแถวผิดยังมีใบเสร็จของตัวเองไหม (อาจมีอีกใบที่ออกก่อนหน้าไม่กี่วินาที)",
      "ตัวอย่าง 999-97170430 CA821/27NOV (3/12/2569): REHC261200508 ไปลง rating 323006 (180-50871450, INHC261200128) → ผู้พัฒนาย้ายไป rating 323008 (INHC261200132 ยอด 5,112.46) gen PDF ใหม่ + history 340102",
    ],
  },
  {
    key: "restore", title: "♻️ Back up / คืนข้อมูลที่ลบไป",
    when: "ลบไปแล้วมีปัญหา ต้องเอาข้อมูลกลับ",
    steps: [
      "ไฟล์ back up เก็บทุกคอลัมน์ รวม id เดิม — ใส่คืนด้วย id เดิมได้ ไม่ชนกับข้อมูลใหม่ (เลข id รันไปข้างหน้าเสมอ)",
      "คืนทีละแถว: INSERT INTO aotga.<ชื่อตาราง> SELECT * FROM jsonb_populate_record(NULL::aotga.<ชื่อตาราง>, '<row_json จากไฟล์>'::jsonb);",
      "ต้องคืนตามลำดับ แม่ก่อนลูก: booking → routing / booking_flight / shipment → breakdown → หัว D/O → awb_do → notification",
      "คืนได้เฉพาะสิ่งที่อยู่ในไฟล์ — งานที่หน้างานทำต่อหลังลบ (เช่น บิลใหม่) จะไม่ย้อนตาม",
    ],
  },
];

// ───────────────────────── SQL templates ─────────────────────────

const S = "aotga.";

export function sqlTemplates(prefix, awb) {
  const A = `'${awb}'`, P = `'${prefix}'`;
  const inBk = `SELECT id FROM ${S}kn_cargo_in_bookings WHERE prefix = ${P} AND awb = ${A}`;
  const exBk = `SELECT id FROM ${S}kn_cargo_bookings WHERE prefix = ${P} AND awb = ${A}`;
  const inShip = `SELECT id FROM ${S}kn_cargo_in_shipments WHERE booking_id IN (${inBk})`;
  const inDo = `SELECT delivery_order_id FROM ${S}kn_cargo_in_awb_delivery_orders WHERE booking_id IN (${inBk})`;
  // หัว D/O ที่มีเฉพาะ AWB นี้
  const inDoOnly = `SELECT d.delivery_order_id FROM ${S}kn_cargo_in_awb_delivery_orders d WHERE d.booking_id IN (${inBk})
    AND NOT EXISTS (SELECT 1 FROM ${S}kn_cargo_in_awb_delivery_orders o WHERE o.delivery_order_id = d.delivery_order_id AND o.booking_id NOT IN (${inBk}))`;

  return [
    {
      key: "find-in", title: "ค้น AWB ขาเข้า (ทุกตารางที่เกี่ยว)", kind: "read",
      sql: `SELECT 'booking' AS t, b.id, b.piece || ' / ' || b.weight || ' / ' || coalesce(b.volume::text,'') AS pcs_wt_vol,
  b.origin || '-' || b.destination || ' ' || coalesce(b.nature_of_goods,'') || ' ' || coalesce(b.mvt_status,'') AS info
FROM ${S}kn_cargo_in_bookings b WHERE b.prefix = ${P} AND b.awb = ${A}
UNION ALL SELECT 'routing', r.id, '', 'flight=' || r.flight_id || ' ' || coalesce(r.mvt_status,'') FROM ${S}kn_cargo_in_booking_routings r WHERE r.booking_id IN (${inBk})
UNION ALL SELECT 'bflight', f.id, '', f.flight_no || ' ' || f.origin || '-' || f.destination || ' ' || coalesce(f.flight_date::text,'') FROM ${S}kn_cargo_in_booking_flights f WHERE f.booking_id IN (${inBk})
UNION ALL SELECT 'shipment', s.id, s.piece || ' / ' || s.weight || ' / ' || coalesce(s.volume::text,''), 'manifest=' || s.manifest_id || ' ' || s.shipment_type FROM ${S}kn_cargo_in_shipments s WHERE s.booking_id IN (${inBk})
UNION ALL SELECT 'breakdown', d.id, d.piece || ' / ' || d.weight, 'shipment=' || d.shipment_id || coalesce(' deleted=' || d.deleted_at::text,'') FROM ${S}kn_cargo_in_breakdowns d WHERE d.shipment_id IN (${inShip})
UNION ALL SELECT 'awb_do', o.id, o.piece || ' / ' || o.weight, 'do=' || o.delivery_order_id || coalesce(' deleted=' || o.deleted_at::text,'') FROM ${S}kn_cargo_in_awb_delivery_orders o WHERE o.booking_id IN (${inBk})
UNION ALL SELECT 'customer', cu.id, '[' || coalesce(cu.type,'ไม่มี type') || ']', 'customer_id=' || coalesce(cu.customer_id::text,'-') || ' address_id=' || coalesce(cu.address_id::text,'-') FROM ${S}kn_cargo_in_booking_customers cu WHERE cu.booking_id IN (${inBk})
ORDER BY 1, 2;`,
    },
    {
      key: "find-ex", title: "ค้น AWB ขาออก (ทุกตารางที่เกี่ยว)", kind: "read",
      sql: `SELECT 'booking' AS t, b.id, b.piece || ' / ' || b.weight AS pcs_wt, b.origin || '-' || b.destination || ' ' || coalesce(b.nature_of_goods,'') AS info
FROM ${S}kn_cargo_bookings b WHERE b.prefix = ${P} AND b.awb = ${A}
UNION ALL SELECT 'warehouse', w.id, w.piece || ' / ' || w.weight, 'created=' || w.created_at::text FROM ${S}kn_cargo_booking_warehouses w WHERE w.booking_id IN (${exBk})
UNION ALL SELECT 'shipment', s.id, s.piece || ' / ' || s.weight, 'manifest=' || s.manifest_id || ' vol=' || coalesce(s.volume::text,'') FROM ${S}kn_cargo_shipments s WHERE s.booking_id IN (${exBk})
UNION ALL SELECT 'rating', h.id, h.info_piece || ' / ' || h.info_weight, coalesce(h.invoice_no,'') || coalesce(' deleted=' || h.deleted_at::text,'') FROM ${S}kn_cargo_handling_ratings h WHERE h.awb = ${A}
ORDER BY 1, 2;`,
    },
    {
      key: "flight", title: "หาเที่ยวบิน (flight_id) + message FFM ของเที่ยวบิน", kind: "read", needsFlight: true,
      sql: (fl) => `SELECT 'flight' AS t, f.id, f.airline_prefix || ' ' || f.flight_no || ' ' || f.depart_airport || '-' || f.arrival_airport AS info, f.std::text AS std, f.airline_version_id::text AS airline_version
FROM ${S}kn_cargo_flights f WHERE f.airline_prefix = ${P} AND f.flight_no = '${fl.no}' AND f.std >= '${fl.date}'::date - 1 AND f.std < '${fl.date}'::date + 2
UNION ALL SELECT 'message', m.id, 'flight=' || m.flight_id, m.created_at::text, (m.message LIKE '%${prefix}-${awb}%')::text
FROM ${S}kn_cargo_imp_messages m WHERE m.flight_id IN (SELECT id FROM ${S}kn_cargo_flights WHERE airline_prefix = ${P} AND flight_no = '${fl.no}' AND std >= '${fl.date}'::date - 1 AND std < '${fl.date}'::date + 2)
UNION ALL SELECT 'manifest', mf.id, 'msg=' || mf.imp_msg_id, coalesce(mf.uld_serial,'') || ' bulk=' || mf.is_bulk, ''
FROM ${S}kn_cargo_in_manifests mf WHERE mf.imp_msg_id IN (SELECT m2.id FROM ${S}kn_cargo_imp_messages m2 WHERE m2.flight_id IN (SELECT id FROM ${S}kn_cargo_flights WHERE airline_prefix = ${P} AND flight_no = '${fl.no}' AND std >= '${fl.date}'::date - 1 AND std < '${fl.date}'::date + 2))
ORDER BY 1, 2;`,
    },
    {
      key: "backup-in", title: "Back up ก่อนลบ AWB ขาเข้า (แล้ว Export เป็น JSON)", kind: "read",
      sql: `SELECT 'kn_cargo_in_bookings' AS tbl, id, to_jsonb(x)::text AS row_json FROM ${S}kn_cargo_in_bookings x WHERE prefix = ${P} AND awb = ${A}
UNION ALL SELECT 'kn_cargo_in_booking_routings', id, to_jsonb(x)::text FROM ${S}kn_cargo_in_booking_routings x WHERE booking_id IN (${inBk})
UNION ALL SELECT 'kn_cargo_in_booking_flights', id, to_jsonb(x)::text FROM ${S}kn_cargo_in_booking_flights x WHERE booking_id IN (${inBk})
UNION ALL SELECT 'kn_cargo_in_shipments', id, to_jsonb(x)::text FROM ${S}kn_cargo_in_shipments x WHERE booking_id IN (${inBk})
UNION ALL SELECT 'kn_cargo_in_breakdowns', id, to_jsonb(x)::text FROM ${S}kn_cargo_in_breakdowns x WHERE shipment_id IN (${inShip})
UNION ALL SELECT 'kn_cargo_in_awb_delivery_orders', id, to_jsonb(x)::text FROM ${S}kn_cargo_in_awb_delivery_orders x WHERE booking_id IN (${inBk})
UNION ALL SELECT 'kn_cargo_in_delivery_orders', id, to_jsonb(x)::text FROM ${S}kn_cargo_in_delivery_orders x WHERE id IN (${inDo})
UNION ALL SELECT 'kn_cargo_notifications', id, to_jsonb(x)::text FROM ${S}kn_cargo_notifications x WHERE delivery_id IN (${inDo})
UNION ALL SELECT 'kn_cargo_in_booking_customers', id, to_jsonb(x)::text FROM ${S}kn_cargo_in_booking_customers x WHERE booking_id IN (${inBk})
UNION ALL SELECT 'kn_cargo_in_booking_dimensions', id, to_jsonb(x)::text FROM ${S}kn_cargo_in_booking_dimensions x WHERE booking_id IN (${inBk})
UNION ALL SELECT 'kn_cargo_in_booking_hawbs', id, to_jsonb(x)::text FROM ${S}kn_cargo_in_booking_hawbs x WHERE booking_id IN (${inBk})
UNION ALL SELECT 'kn_cargo_in_other_charges', id, to_jsonb(x)::text FROM ${S}kn_cargo_in_other_charges x WHERE booking_id IN (${inBk})
UNION ALL SELECT 'kn_cargo_in_rate_details', id, to_jsonb(x)::text FROM ${S}kn_cargo_in_rate_details x WHERE booking_id IN (${inBk})
UNION ALL SELECT 'kn_cargo_in_accountings', id, to_jsonb(x)::text FROM ${S}kn_cargo_in_accountings x WHERE booking_id IN (${inBk});`,
    },
    {
      key: "delete-in", title: "ลบ AWB ขาเข้า (ต้อง back up ก่อน!)", kind: "danger",
      sql: `-- ลบทั้งหมดในคำสั่งเดียว ถ้ามีตารางลูกอื่นค้างอยู่ (เช่น hawbs, rate_details) จะ error และไม่ลบอะไรเลย → ตรวจ back up ก่อน
WITH d_notif AS (
  DELETE FROM ${S}kn_cargo_notifications WHERE delivery_id IN (${inDoOnly}) RETURNING id
), d_awbdo AS (
  DELETE FROM ${S}kn_cargo_in_awb_delivery_orders WHERE booking_id IN (${inBk}) RETURNING id
), d_do AS (
  DELETE FROM ${S}kn_cargo_in_delivery_orders WHERE id IN (${inDoOnly}) RETURNING id
), d_bd AS (
  DELETE FROM ${S}kn_cargo_in_breakdowns WHERE shipment_id IN (${inShip}) RETURNING id
), d_ship AS (
  DELETE FROM ${S}kn_cargo_in_shipments WHERE booking_id IN (${inBk}) RETURNING id
), d_bf AS (
  DELETE FROM ${S}kn_cargo_in_booking_flights WHERE booking_id IN (${inBk}) RETURNING id
), d_rt AS (
  DELETE FROM ${S}kn_cargo_in_booking_routings WHERE booking_id IN (${inBk}) RETURNING id
), d_bk AS (
  DELETE FROM ${S}kn_cargo_in_bookings WHERE prefix = ${P} AND awb = ${A} RETURNING id
)
SELECT (SELECT count(*) FROM d_notif) AS notifications, (SELECT count(*) FROM d_awbdo) AS awb_do, (SELECT count(*) FROM d_do) AS do_header,
  (SELECT count(*) FROM d_bd) AS breakdowns, (SELECT count(*) FROM d_ship) AS shipments, (SELECT count(*) FROM d_bf) AS bflights,
  (SELECT count(*) FROM d_rt) AS routings, (SELECT count(*) FROM d_bk) AS bookings;`,
    },
  ];
}

// ───────────────────────── UI ─────────────────────────

function useCopy() {
  const [copied, setCopied] = useState("");
  async function copy(key, text) {
    try { await navigator.clipboard.writeText(text); }
    catch {
      const ta = document.createElement("textarea");
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); } catch { /* ignore */ }
      document.body.removeChild(ta);
    }
    setCopied(key);
    setTimeout(() => setCopied((k) => (k === key ? "" : k)), 1500);
  }
  return [copied, copy];
}

function FfmChecker({ c }) {
  const [text, setText] = useState("");
  const r = useMemo(() => parseFFM(text), [text]);
  const bad = r.awbs.filter((a) => a.issues.some((x) => !x.startsWith("ไม่มีบรรทัด SHC")));
  const card = { background: c.card, border: `1px solid ${c.border}`, borderRadius: 12, padding: 14 };
  const th = { textAlign: "left", padding: "6px 8px", fontSize: 11.5, color: c.text400, fontWeight: 700, borderBottom: `1px solid ${c.border}`, whiteSpace: "nowrap" };
  const td = { padding: "7px 8px", fontSize: 12.5, color: c.text900, borderBottom: `1px solid ${c.borderSoft}`, verticalAlign: "top" };

  return (
    <div style={{ display: "grid", gap: 10 }}>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} spellCheck={false}
        placeholder={"วาง FFM ที่หน้างานส่งมา เช่น\nFFM/8\n1/TG221/27OCT/BKK/HSTEN\nHKT\n217-75613171BKKHKT/T16K115MC0.02/FRESH ATEMIA\n/PER\nLAST"}
        style={{ width: "100%", boxSizing: "border-box", border: `1px solid ${c.border}`, borderRadius: 12, padding: "10px 12px", fontSize: 13,
          fontFamily: "ui-monospace,Consolas,monospace", outline: "none", background: c.card, color: c.text900, resize: "vertical", lineHeight: 1.5 }} />

      {text.trim() && (
        <>
          <div style={{ ...card, borderColor: bad.length || r.problems.length ? c.danger : c.ok }}>
            <div style={{ fontSize: 14, fontWeight:600, color: bad.length ? c.danger : r.problems.length ? c.warn : c.ok }}>
              {bad.length ? `❌ มี AWB ผิด ${bad.length} ใบ — ส่งกลับหน้างานแก้ก่อน อย่าเพิ่งยิง Postman`
                : r.problems.length ? "⚠️ อ่านได้ แต่มีจุดที่ควรเช็ก" : "✅ รูปแบบถูกต้อง ยิง Postman ต่อได้"}
            </div>
            {r.header && (
              <div style={{ fontSize: 12.5, color: c.text500, marginTop: 6, lineHeight: 1.7 }}>
                เที่ยวบิน <b style={{ color: c.text900 }}>{r.header.flight}</b> · วันที่ {r.header.date} · ออกจาก {r.header.origin}
                {r.header.reg && <> · ทะเบียน {r.header.reg}</>}
                {r.unloading.length > 0 && <> · ลงที่ {r.unloading.join(", ")}</>}
                {" · "}{r.ulds.length ? `ULD ${r.ulds.length} ตู้` : "BULK (ไม่มี ULD)"} · {r.awbs.length} AWB
              </div>
            )}
            {r.problems.length > 0 && (
              <ul style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: 12.5, color: c.warn, lineHeight: 1.7 }}>
                {r.problems.map((p, i) => <li key={i}>{p}</li>)}
              </ul>
            )}
          </div>

          {r.awbs.length > 0 && (
            <div style={{ ...card, padding: 0, overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 640 }}>
                <thead><tr>
                  <th style={th}>AWB</th><th style={th}>เส้นทาง</th><th style={th}>T/P</th><th style={th}>ชิ้น</th><th style={th}>กก.</th>
                  <th style={th}>ลบ.ม.</th><th style={th}>สินค้า</th><th style={th}>SHC</th><th style={th}>ULD</th><th style={th}>ตรวจ</th>
                </tr></thead>
                <tbody>
                  {r.awbs.map((a) => (
                    <tr key={a.line}>
                      <td style={{ ...td, fontFamily: "ui-monospace,Consolas,monospace", whiteSpace: "nowrap" }}>{a.prefix}-{a.awb}</td>
                      <td style={td}>{a.orig}-{a.dest}</td>
                      <td style={td}>{a.code}{a.code === "P" ? " (บางส่วน)" : ""}</td>
                      <td style={td}>{a.pcs}</td><td style={td}>{a.wt}</td><td style={td}>{a.vol ?? "-"}</td>
                      <td style={td}>{a.nature}</td><td style={td}>{a.shc.join(", ") || "-"}</td><td style={td}>{a.uld}</td>
                      <td style={{ ...td, minWidth: 200 }}>
                        {a.issues.length === 0 ? <span style={{ color: c.ok, fontWeight: 700 }}>✓ ผ่าน</span> : (
                          <div style={{ color: c.danger, lineHeight: 1.6 }}>
                            {a.issues.map((x, i) => <div key={i}>• {x}</div>)}
                            {a.cands.length > 0 && <div style={{ color: c.warn }}>เลขที่ผ่าน check digit: {a.cands.map((x) => `${a.prefix}-${x}`).join(", ")} (ต้องให้หน้างานยืนยัน)</div>}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function SopList({ c }) {
  const [open, setOpen] = useState("rules");
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <div style={{ fontSize: 12, color: c.text400, margin: "0 2px" }}>เลือกหัวข้อที่ตรงกับเคส · อัปเดตล่าสุด {SOP_UPDATED}</div>
      {SOPS.map((s) => {
        const on = open === s.key;
        return (
          <div key={s.key} style={{ background: c.card, border: `1px solid ${on ? c.text400 : c.border}`, borderRadius: 12, overflow: "hidden" }}>
            <div onClick={() => setOpen(on ? "" : s.key)} style={{ padding: "12px 14px", cursor: "pointer", display: "flex", gap: 10, alignItems: "center" }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14.5, fontWeight:600, color: c.text900 }}>{s.title}</div>
                {s.when && <div style={{ fontSize: 12, color: c.text500, marginTop: 2 }}>ใช้เมื่อ: {s.when}</div>}
              </div>
              <span style={{ fontSize: 11.5, color: c.text400 }}>{s.steps.length} ขั้นตอน</span>
              <span style={{ color: c.text400, fontSize: 12 }}>{on ? "▴" : "▾"}</span>
            </div>
            {on && (
              <ol style={{ margin: 0, padding: "4px 16px 14px", listStyle: "none", display: "grid", gap: 8, borderTop: `1px solid ${c.borderSoft}` }}>
                {s.steps.map((st, i) => (
                  <li key={i} style={{ display: "flex", gap: 10, alignItems: "flex-start", paddingTop: 8 }}>
                    <span style={{ width: 22, height: 22, borderRadius: "50%", background: c.borderSoft, color: c.text900, fontSize: 12, fontWeight: 700,
                      display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, marginTop: 1 }}>{i + 1}</span>
                    <span style={{ fontSize: 13.5, color: c.text900, lineHeight: 1.65, wordBreak: "break-word" }}>{st}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        );
      })}
    </div>
  );
}

function SqlTemplates({ c }) {
  const [awbText, setAwbText] = useState("");
  const [flNo, setFlNo] = useState("");
  const [flDate, setFlDate] = useState("");
  const [backedUp, setBackedUp] = useState(false);
  const [copied, copy] = useCopy();

  const m = awbText.replace(/\s/g, "").match(/^(\d{3})-?(\d{8})$/);
  const prefix = m?.[1], awb = m?.[2];
  const flight = /^\d{1,4}[A-Z]?$/.test(flNo.trim().toUpperCase()) && /^\d{4}-\d{2}-\d{2}$/.test(flDate) ? { no: flNo.trim().toUpperCase(), date: flDate } : null;
  const tpls = m ? sqlTemplates(prefix, awb) : [];

  const IS = { border: `1px solid ${c.border}`, borderRadius: 10, padding: "9px 12px", fontSize: 13.5, fontFamily: "inherit", outline: "none",
    background: c.card, color: c.text900, boxSizing: "border-box" };

  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 8 }}>
        <input value={awbText} onChange={(e) => setAwbText(e.target.value)} placeholder="เลข AWB เช่น 217-75613171"
          style={{ ...IS, width: "100%", fontFamily: "ui-monospace,Consolas,monospace" }} />
        {awbText.trim() && !m && <div style={{ fontSize: 12, color: c.danger }}>รูปแบบต้องเป็น prefix 3 หลัก - เลข AWB 8 หลัก</div>}
        {m && !awbCheckOk(awb) && <div style={{ fontSize: 12, color: c.warn }}>⚠️ เลข {awb} ไม่ผ่าน check digit — ตรวจเลขอีกครั้ง</div>}
      </div>

      {!m ? (
        <div style={{ textAlign: "center", color: c.text400, padding: "30px 10px", fontSize: 13 }}>ใส่เลข AWB ก่อน แล้วจะได้ query พร้อมคัดลอกไปรันใน Dataflare</div>
      ) : tpls.map((t) => {
        if (t.kind === "danger" && !backedUp) {
          return (
            <div key={t.key} style={{ background: c.card, border: `1px dashed ${c.danger}`, borderRadius: 12, padding: 14 }}>
              <div style={{ fontSize: 14, fontWeight:600, color: c.danger }}>🔒 {t.title}</div>
              <label style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 8, fontSize: 13, color: c.text900, cursor: "pointer" }}>
                <input type="checkbox" checked={backedUp} onChange={(e) => setBackedUp(e.target.checked)} />
                ฉัน back up และเปิดไฟล์เช็กแล้วว่าครบทุกแถว
              </label>
            </div>
          );
        }
        const sql = typeof t.sql === "function" ? (flight ? t.sql(flight) : "") : t.sql;
        return (
          <div key={t.key} style={{ background: c.card, border: `1px solid ${t.kind === "danger" ? c.danger : c.border}`, borderRadius: 12, overflow: "hidden" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 12px", borderBottom: `1px solid ${c.borderSoft}` }}>
              <div style={{ flex: 1, fontSize: 13.5, fontWeight:600, color: t.kind === "danger" ? c.danger : c.text900 }}>
                {t.kind === "danger" ? "⚠️ " : "🔎 "}{t.title}
              </div>
              {sql && (
                <button onClick={() => copy(t.key, sql)} style={{ background: t.kind === "danger" ? c.danger : c.ink, border: "none", color: "#fff", borderRadius: 8,
                  padding: "6px 12px", fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap" }}>
                  {copied === t.key ? "✓ คัดลอกแล้ว" : "คัดลอก"}
                </button>
              )}
            </div>
            {t.needsFlight && (
              <div style={{ display: "flex", gap: 8, padding: "10px 12px 0", flexWrap: "wrap" }}>
                <input value={flNo} onChange={(e) => setFlNo(e.target.value)} placeholder="เลขเที่ยวบิน เช่น 221" style={{ ...IS, width: 170 }} />
                <input type="date" value={flDate} onChange={(e) => setFlDate(e.target.value)} style={{ ...IS, width: 170 }} />
                <span style={{ fontSize: 12, color: c.text400, alignSelf: "center" }}>prefix สายการบินใช้ {prefix} จากเลข AWB</span>
              </div>
            )}
            {sql ? (
              <pre style={{ margin: 0, padding: "10px 12px", fontSize: 11.5, lineHeight: 1.55, color: c.text900, background: c.bg, overflowX: "auto",
                fontFamily: "ui-monospace,Consolas,monospace", maxHeight: 260 }}>{sql}</pre>
            ) : (
              <div style={{ padding: "10px 12px 12px", fontSize: 12.5, color: c.text400 }}>ใส่เลขเที่ยวบินและวันที่ก่อน</div>
            )}
          </div>
        );
      })}
    </div>
  );
}


// ───────────────────────── ตัวช่วยแก้น้ำหนัก ─────────────────────────
// สร้าง SQL แก้ชิ้น / น้ำหนัก (/ ลบ.ม.) ทุกตารางที่เกี่ยวในคำสั่งเดียว
// กันพลาด: แก้เฉพาะเมื่อ AWB มี booking 1 ใบ และ shipment 1 แถว (ถ้ามีหลาย shipment = เคส partial ต้องแก้มือ)

export function amendSql(dir, prefix, awb, pcs, wt, vol, uid) {
  const P = `'${prefix}'`, A = `'${awb}'`;
  const V = vol === "" ? null : vol;
  if (dir === "in") {
    const bk = `SELECT id FROM ${S}kn_cargo_in_bookings WHERE prefix = ${P} AND awb = ${A}`;
    const guard = `(SELECT count(*) FROM ${S}kn_cargo_in_bookings WHERE prefix = ${P} AND awb = ${A}) = 1
    AND (SELECT count(*) FROM ${S}kn_cargo_in_shipments WHERE booking_id IN (${bk})) = 1`;
    const setV = V === null ? "" : `, volume = ${V}`;
    return `-- แก้ AWB ขาเข้า ${prefix}-${awb} เป็น ${pcs} ชิ้น / ${wt} กก.${V === null ? "" : ` / ${V} ลบ.ม.`}
-- ถ้าผลออกมา 0 ทุกช่อง = ไม่ได้แก้อะไร (ไม่พบ AWB / มีหลาย booking / หลาย shipment)
WITH u_bk AS (
  UPDATE ${S}kn_cargo_in_bookings SET piece = ${pcs}, weight = ${wt}${setV}, updated_at = now(), updated_by = ${uid}
  WHERE prefix = ${P} AND awb = ${A} AND ${guard}
  RETURNING id
), u_ship AS (
  UPDATE ${S}kn_cargo_in_shipments SET piece = ${pcs}, weight = ${wt}${setV}, updated_at = now(), updated_by = ${uid}
  WHERE booking_id IN (${bk}) AND ${guard}
  RETURNING id
), u_bd AS (
  UPDATE ${S}kn_cargo_in_breakdowns SET piece = ${pcs}, weight = ${wt}${setV}, updated_at = now(), updated_by = ${uid}
  WHERE deleted_at IS NULL AND shipment_id IN (SELECT id FROM ${S}kn_cargo_in_shipments WHERE booking_id IN (${bk})) AND ${guard}
  RETURNING id
), u_do AS (
  UPDATE ${S}kn_cargo_in_awb_delivery_orders SET piece = ${pcs}, weight = ${wt}${setV}
  WHERE deleted_at IS NULL AND booking_id IN (${bk}) AND ${guard}
  RETURNING id
)
SELECT (SELECT count(*) FROM u_bk) AS booking, (SELECT count(*) FROM u_ship) AS shipment,
  (SELECT count(*) FROM u_bd) AS breakdown, (SELECT count(*) FROM u_do) AS awb_do;`;
  }
  const bk = `SELECT id FROM ${S}kn_cargo_bookings WHERE prefix = ${P} AND awb = ${A}`;
  const guard = `(SELECT count(*) FROM ${S}kn_cargo_bookings WHERE prefix = ${P} AND awb = ${A}) = 1
    AND (SELECT count(*) FROM ${S}kn_cargo_shipments WHERE booking_id IN (${bk})) <= 1`;
  return `-- แก้ AWB ขาออก ${prefix}-${awb} เป็น ${pcs} ชิ้น / ${wt} กก.${V === null ? "" : ` / ${V} ลบ.ม.`}
-- ไม่แก้ตารางรับเข้าคลัง (booking_warehouses) — ถ้ามีแถวซ้ำ ต้องลบแถวซ้ำแยก (ดูขั้นที่ 1)
WITH u_bk AS (
  UPDATE ${S}kn_cargo_bookings SET piece = ${pcs}, weight = ${wt}, updated_at = now()
  WHERE prefix = ${P} AND awb = ${A} AND ${guard}
  RETURNING id
), u_ship AS (
  UPDATE ${S}kn_cargo_shipments SET piece = ${pcs}, weight = ${wt}${V === null ? "" : `, volume = ${V}`}, updated_at = now(), updated_by = ${uid}
  WHERE booking_id IN (${bk}) AND ${guard}
  RETURNING id
), u_rt AS (
  UPDATE ${S}kn_cargo_handling_ratings SET info_piece = ${pcs}, info_weight = ${wt}
  WHERE awb = ${A} AND ${guard}
  RETURNING id
)
SELECT (SELECT count(*) FROM u_bk) AS booking, (SELECT count(*) FROM u_ship) AS shipment, (SELECT count(*) FROM u_rt) AS rating;`;
}

export function warehouseCheckSql(prefix, awb) {
  return `-- นับแถวรับเข้าคลัง: ถ้ามี 2 แถวค่าเท่ากัน สร้างห่างกันไม่กี่วินาที = กดรับเข้าคลังซ้ำ (ลบแถวซ้ำ ต้อง back up ก่อน)
SELECT w.id, w.piece || ' / ' || w.weight AS pcs_wt, w.created_at::text AS created, w.updated_at::text AS updated
FROM ${S}kn_cargo_booking_warehouses w
WHERE w.booking_id IN (SELECT id FROM ${S}kn_cargo_bookings WHERE prefix = '${prefix}' AND awb = '${awb}')
ORDER BY w.id;`;
}

// ── SQL สำหรับเคส Partial / Split (ใช้ในผู้ช่วย AI) ──

// ภาพรวม AWB ขาออก: แต่ละ booking อยู่เที่ยวไหน (D = departed) คลังเท่าไร shipment ที่บินแล้ว
export function exportOverviewSql(prefix, awb) {
  return `-- ภาพรวม AWB ${prefix}-${awb} (ขาออก) — อ่านอย่างเดียว
-- fl = เที่ยวที่ผูกอยู่ (ลงท้าย D = departed แล้ว) · wh = คลัง id:ชิ้น/กก./ปริมาตร · sh = shipment ที่บินแล้ว ชิ้น/กก.@flight_id · td = ผูกกับ T/S
SELECT b.id, b.split_status s, b.mvt_status m, b.ref_split rs, r.id rid, r.flight_id fid,
  f.flight_no||'/'||to_char(f.std AT TIME ZONE 'Asia/Bangkok','DDMON')||CASE WHEN f.dep_at IS NULL THEN '' ELSE ' D' END fl,
  (SELECT string_agg(w.id||':'||w.piece||'/'||w.weight||'/'||w.volume,' ') FROM ${S}kn_cargo_booking_warehouses w WHERE w.booking_id=b.id) wh,
  (SELECT string_agg(s.piece||'/'||s.weight||'@'||im.flight_id,' ') FROM ${S}kn_cargo_shipments s
     JOIN ${S}kn_cargo_manifests m ON m.id=s.manifest_id LEFT JOIN ${S}kn_cargo_imp_messages im ON im.id=m.imp_msg_id
     WHERE s.booking_id=b.id) sh,
  (SELECT count(*) FROM ${S}kn_cargo_transit_history_details t WHERE t.to_out_booking_id=b.id) td
FROM ${S}kn_cargo_bookings b
LEFT JOIN ${S}kn_cargo_booking_routings r ON r.booking_id=b.id
LEFT JOIN ${S}kn_cargo_flights f ON f.id=r.flight_id
WHERE b.prefix='${prefix}' AND b.awb='${awb}' ORDER BY b.id;`;
}

// หาเที่ยวบินของสายการบินตามเลข prefix ช่วงวันที่ (ดู id และ departed หรือยัง)
export function flightRangeSql(airlinePrefix, flightNos, from, to) {
  const list = flightNos.map((n) => `'${n}'`).join(",");
  return `-- เที่ยวบิน ${flightNos.join("/")} (prefix ${airlinePrefix}) ${from} ถึง ${to} — dep_at ว่าง = ยังไม่ออก
SELECT id, flight_no, type, (std AT TIME ZONE 'Asia/Bangkok')::text AS std_th, dep_at::text AS departed
FROM ${S}kn_cargo_flights
WHERE airline_prefix='${airlinePrefix}' AND flight_no IN (${list})
  AND std BETWEEN '${from}' AND '${to}'::date + 1
ORDER BY std;`;
}

// back up ทุกตารางของ AWB ขาออก → กดดาวน์โหลดผลเป็น JSON
export function exportBackupSql(prefix, awb) {
  return `-- BACK UP ทุกตารางของ ${prefix}-${awb} (ขาออก) → ปุ่มดาวน์โหลดมุมขวาล่าง → JSON → ตั้งชื่อ backup_<งาน>_${prefix}-${awb}_<วันที่>.json
SELECT * FROM (
  SELECT 'awb:'||c.table_name t, query_to_xml(format('SELECT * FROM aotga.%I WHERE awb = %L', c.table_name, '${awb}'), true, false, '')::text j
  FROM information_schema.columns c
  WHERE c.table_schema='aotga' AND c.column_name='awb' AND c.table_name LIKE 'kn_cargo_%'
  UNION ALL
  SELECT 'exbk:'||c.table_name, query_to_xml(format('SELECT * FROM aotga.%I WHERE booking_id IN (SELECT id FROM aotga.kn_cargo_bookings WHERE prefix=''${prefix}'' AND awb=''${awb}'')', c.table_name), true, false, '')::text
  FROM information_schema.columns c
  WHERE c.table_schema='aotga' AND c.column_name='booking_id' AND c.table_name LIKE 'kn_cargo_%'
) z WHERE j <> '';`;
}

// ย้าย routing ของ booking ไปอีกเที่ยว — มีเงื่อนไขค่าเดิมกันแก้ผิดแถว/รันซ้ำ + SQL ย้อนกลับ
export function moveRoutingSql({ routingId, bookingId, fromFlightId, toFlightId, uid }) {
  return `-- ย้าย routing ${routingId} (booking ${bookingId}) จาก flight ${fromFlightId} → ${toFlightId}
-- ต้องได้ผล 1 แถว · ถ้าได้ 0 แถว = ข้อมูลไม่ตรง (มีคนแก้ไปแล้ว / id ผิด) ให้หยุดแล้วค้นภาพรวมใหม่
UPDATE ${S}kn_cargo_booking_routings
   SET flight_id = ${toFlightId}, updated_at = now(), updated_by = ${uid}
 WHERE id = ${routingId} AND booking_id = ${bookingId} AND flight_id = ${fromFlightId}
RETURNING id, booking_id, flight_id;

-- ย้อนกลับ (ถ้าจำเป็น):
-- UPDATE ${S}kn_cargo_booking_routings SET flight_id = ${fromFlightId} WHERE id = ${routingId};`;
}

// แก้ยอดคลังของ booking (เช่น Newest ใส่ยอดผิด) — ปริมาตรคิดตามสัดส่วนถ้าไม่ระบุ
export function fixWarehouseSql({ whId, bookingId, oldPiece, oldWeight, oldVolume, piece, weight, volume, uid }) {
  const volExpr = volume !== "" && volume != null ? String(volume)
    : (oldVolume !== "" && oldVolume != null && Number(oldPiece) > 0 ? String(Math.round((Number(oldVolume) * Number(piece) / Number(oldPiece)) * 1000) / 1000) : "volume");
  const undo = oldWeight !== "" && oldWeight != null
    ? `-- UPDATE ${S}kn_cargo_booking_warehouses SET piece = ${oldPiece}, weight = ${oldWeight}${oldVolume !== "" && oldVolume != null ? `, volume = ${oldVolume}` : ""} WHERE id = ${whId};`
    : `-- จดค่าเดิม (ชิ้น/น้ำหนัก/ปริมาตร) จากผลค้นภาพรวมไว้ก่อนรัน`;
  return `-- แก้ยอดคลัง ${whId} (booking ${bookingId}) จาก ${oldPiece} ชิ้น → ${piece} ชิ้น / ${weight} กก.
-- ต้องได้ผล 1 แถว · ถ้าได้ 0 แถว = ยอดเดิมไม่ใช่ ${oldPiece} ชิ้นแล้ว ให้ค้นภาพรวมใหม่
UPDATE ${S}kn_cargo_booking_warehouses
   SET piece = ${piece}, weight = ${weight}, volume = ${volExpr}, updated_at = now(), updated_by = ${uid}
 WHERE id = ${whId} AND booking_id = ${bookingId} AND piece = ${oldPiece}
RETURNING id, booking_id, piece, weight, volume;

-- ย้อนกลับ (ถ้าจำเป็น):
${undo}`;
}

function AmendHelper({ c }) {
  const [dir, setDir] = useState("in");
  const [awbText, setAwbText] = useState("");
  const [pcs, setPcs] = useState("");
  const [wt, setWt] = useState("");
  const [vol, setVol] = useState("");
  const [uid, setUid] = useState("135");
  const [copied, copy] = useCopy();

  const m = awbText.replace(/\s/g, "").match(/^(\d{3})-?(\d{8})$/);
  const prefix = m?.[1], awb = m?.[2];
  const num = (x) => /^\d+(\.\d+)?$/.test(String(x).trim());
  const ok = m && /^\d+$/.test(pcs.trim()) && num(wt) && (vol.trim() === "" || num(vol)) && /^\d+$/.test(uid.trim());

  const IS = { border: `1px solid ${c.border}`, borderRadius: 10, padding: "9px 12px", fontSize: 13.5, fontFamily: "inherit", outline: "none",
    background: c.card, color: c.text900, boxSizing: "border-box", width: "100%" };
  const LB = { fontSize: 12, color: c.text500, fontWeight: 700, marginBottom: 4, display: "block" };
  const chip = (on) => ({ padding: "8px 14px", borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
    border: `1px solid ${on ? c.ink : c.border}`, background: on ? c.ink : c.card, color: on ? c.onInk : c.text500 });

  const steps = [];
  if (ok) {
    const t = sqlTemplates(prefix, awb);
    const find = t.find((x) => x.key === (dir === "in" ? "find-in" : "find-ex")).sql;
    steps.push({ key: "s1", title: "ขั้นที่ 1 — ค้นดูค่าปัจจุบัน", note: "รันแล้วดูคอลัมน์ pcs_wt ว่าแถวไหนผิด" + (dir === "in" ? "" : " และดูว่ามีแถว warehouse เกิน 1 แถวไหม"), sql: find, kind: "read" });
    if (dir === "ex") steps.push({ key: "s1b", title: "ขั้นที่ 1.1 — เช็กแถวรับเข้าคลังซ้ำ", note: "ถ้ามีมากกว่า 1 แถว ให้ส่งเคสให้ admin/dev ลบแถวซ้ำ (back up ก่อน) — แก้ตัวเลขอย่างเดียวไม่หาย", sql: warehouseCheckSql(prefix, awb), kind: "read" });
    steps.push({ key: "s2", title: "ขั้นที่ 2 — แก้ทุกตารางในคำสั่งเดียว", note: "ผลจะบอกจำนวนแถวที่แก้ในแต่ละตาราง ถ้าได้ 0 ทั้งหมด = ไม่ได้แก้ (AWB ไม่พบ / มีหลาย shipment ต้องแก้มือ)", sql: amendSql(dir, prefix, awb, pcs.trim(), wt.trim(), vol.trim(), uid.trim()), kind: "danger" });
    steps.push({ key: "s3", title: "ขั้นที่ 3 — ค้นซ้ำให้ทุกแถวถูก", note: "pcs_wt ทุกแถวต้องเป็น " + `${pcs} / ${wt}` + " แล้วบอกหน้างานปิดหน้าจอเปิดใหม่เช็ก", sql: find, kind: "read" });
  }

  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div style={{ background: c.card, border: `1px solid ${c.border}`, borderRadius: 12, padding: 14, display: "grid", gap: 10 }}>
        <div style={{ display: "flex", gap: 6 }}>
          <button onClick={() => setDir("in")} style={chip(dir === "in")}>ขาเข้า (Import)</button>
          <button onClick={() => setDir("ex")} style={chip(dir === "ex")}>ขาออก (Export)</button>
        </div>
        <div>
          <label style={LB}>เลข AWB</label>
          <input value={awbText} onChange={(e) => setAwbText(e.target.value)} placeholder="เช่น 829-05306136" style={{ ...IS, fontFamily: "ui-monospace,Consolas,monospace" }} />
          {awbText.trim() && !m && <div style={{ fontSize: 12, color: c.danger, marginTop: 4 }}>รูปแบบต้องเป็น prefix 3 หลัก - เลข AWB 8 หลัก</div>}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(120px,1fr))", gap: 8 }}>
          <div><label style={LB}>ชิ้นที่ถูก</label><input value={pcs} onChange={(e) => setPcs(e.target.value)} inputMode="numeric" placeholder="1" style={IS} /></div>
          <div><label style={LB}>น้ำหนักที่ถูก (กก.)</label><input value={wt} onChange={(e) => setWt(e.target.value)} inputMode="decimal" placeholder="8" style={IS} /></div>
          <div><label style={LB}>ลบ.ม. (ไม่บังคับ)</label><input value={vol} onChange={(e) => setVol(e.target.value)} inputMode="decimal" placeholder="เว้นว่าง = ไม่แก้" style={IS} /></div>
          <div><label style={LB}>user id ผู้แก้</label><input value={uid} onChange={(e) => setUid(e.target.value)} inputMode="numeric" style={IS} /></div>
        </div>
        <div style={{ fontSize: 12, color: c.text400, lineHeight: 1.6 }}>
          {dir === "in" ? "จะแก้: booking · shipment · breakdown · AWB D/O (ถ้ามี)" : "จะแก้: booking · shipment · handling rating (หน้า Document Details) — ไม่แตะตารางรับเข้าคลัง"}
        </div>
      </div>

      {!ok ? (
        <div style={{ textAlign: "center", color: c.text400, padding: "26px 10px", fontSize: 13 }}>ใส่เลข AWB + ชิ้น + น้ำหนักที่ถูก แล้วจะได้ SQL ทีละขั้น</div>
      ) : steps.map((st) => (
        <div key={st.key} style={{ background: c.card, border: `1px solid ${st.kind === "danger" ? c.danger : c.border}`, borderRadius: 12, overflow: "hidden" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 12px", borderBottom: `1px solid ${c.borderSoft}` }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13.5, fontWeight:600, color: st.kind === "danger" ? c.danger : c.text900 }}>{st.title}</div>
              <div style={{ fontSize: 12, color: c.text500, marginTop: 2, lineHeight: 1.5 }}>{st.note}</div>
            </div>
            <button onClick={() => copy(st.key, st.sql)} style={{ background: st.kind === "danger" ? c.danger : c.ink, border: "none", color: "#fff", borderRadius: 8,
              padding: "6px 12px", fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap" }}>
              {copied === st.key ? "✓ คัดลอกแล้ว" : "คัดลอก"}
            </button>
          </div>
          <pre style={{ margin: 0, padding: "10px 12px", fontSize: 11.5, lineHeight: 1.55, color: c.text900, background: c.bg, overflowX: "auto",
            fontFamily: "ui-monospace,Consolas,monospace", maxHeight: 220 }}>{st.sql}</pre>
        </div>
      ))}
      <div style={{ fontSize: 12, color: c.text400, lineHeight: 1.6 }}>วิธีรัน: กดคัดลอก → Dataflare หน้า SQL Query → Ctrl+A แล้ว Ctrl+V → Ctrl+Enter</div>
    </div>
  );
}

// ───────────────────────── Claude skill ─────────────────────────
// skill = SKILL.md + references/queries.md (ไฟล์ใน repo) + references/sops.md (สร้างจาก SOPS ตอนกดดาวน์โหลด จึงตรงกับ SOP ล่าสุดเสมอ)

export function sopsMarkdown() {
  const out = [`# SOP เคส WMS (จาก ServiceLog → WMS Toolkit, อัปเดต ${SOP_UPDATED})`, "",
    "แต่ละหัวข้อ: ใช้เมื่อ = อาการที่หน้างานแจ้ง · ขั้นตอน = วิธีที่ใช้แก้เคสจริง (ตัวอย่างเคสอยู่ท้ายหัวข้อ)",
    "คำว่า 'SQL template' / 'แท็บ…' หมายถึงเครื่องมือในหน้า WMS Toolkit — ถ้าไม่มีให้ใช้ query ใน references/queries.md แทน", ""];
  for (const s of SOPS) {
    out.push(`## ${s.title}`, "");
    if (s.when) out.push(`**ใช้เมื่อ:** ${s.when}`, "");
    s.steps.forEach((st, i) => out.push(`${i + 1}. ${st}`));
    out.push("");
  }
  return out.join("\n");
}

function SkillDownload({ c }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const download = async () => {
    setBusy(true); setErr("");
    try {
      const [{ default: JSZip }, skill, queries] = await Promise.all([
        import("jszip"),
        import("../skills/wms-support/SKILL.md?raw"),
        import("../skills/wms-support/references/queries.md?raw"),
      ]);
      const zip = new JSZip();
      const dir = zip.folder("wms-support");
      dir.file("SKILL.md", skill.default);
      dir.file("references/queries.md", queries.default);
      dir.file("references/sops.md", sopsMarkdown());
      const blob = await zip.generateAsync({ type: "blob" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = "wms-support.zip";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (e) {
      setErr(String(e?.message || e));
    } finally { setBusy(false); }
  };
  const box = { background: c.card, border: `1px solid ${c.border}`, borderRadius: 12, padding: "14px 16px" };
  const li = { fontSize: 13.5, color: c.text700 || c.text900, lineHeight: 1.7 };
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div style={box}>
        <div style={{ fontSize: 15, fontWeight: 700, color: c.text900 }}>🤖 Skill "WMS Support" สำหรับ Claude</div>
        <div style={{ fontSize: 13, color: c.text500, marginTop: 4, lineHeight: 1.6 }}>
          รวมกติกา, โครงสร้างตาราง, query สำเร็จรูป และ SOP ทุกหัวข้อในหน้านี้ (อัปเดต {SOP_UPDATED}) ให้ Claude ใช้แก้เคส WMS แบบเดียวกับที่ทีมทำ
        </div>
        <button onClick={download} disabled={busy} style={{ marginTop: 12, padding: "9px 16px", borderRadius: 8, border: "none",
          background: c.ink, color: c.onInk, fontWeight: 700, fontSize: 13.5, cursor: busy ? "wait" : "pointer", fontFamily: "inherit" }}>
          {busy ? "กำลังสร้างไฟล์…" : "⬇️ ดาวน์โหลด wms-support.zip"}
        </button>
        {err && <div style={{ color: c.danger, fontSize: 12.5, marginTop: 8 }}>ดาวน์โหลดไม่สำเร็จ: {err}</div>}
      </div>
      <div style={box}>
        <div style={{ fontSize: 14, fontWeight: 700, color: c.text900, marginBottom: 6 }}>วิธีติดตั้ง</div>
        <ol style={{ margin: 0, paddingLeft: 20 }}>
          <li style={li}>เปิด Claude (เว็บหรือแอป) → <b>Customize → Skills</b></li>
          <li style={li}>กด <b>+</b> / Upload skill → เลือกไฟล์ <b>wms-support.zip</b> (ไม่ต้องแตกไฟล์) → เปิดสวิตช์ให้ใช้งาน</li>
          <li style={li}>ถ้าไม่เห็นเมนู Skills: เปิด Code execution ใน Settings → Capabilities ก่อน</li>
          <li style={li}>ใช้งาน: ส่งภาพเคสจาก Request for Support ให้ Claude แล้วบอก "ช่วยแก้เคสนี้" — Claude จะอ่าน skill เอง</li>
          <li style={li}>SOP มีอัปเดต → กดดาวน์โหลดใหม่แล้วอัปโหลดทับ</li>
        </ol>
      </div>
      <div style={box}>
        <div style={{ fontSize: 14, fontWeight: 700, color: c.text900, marginBottom: 6 }}>ข้อควรรู้</div>
        <ul style={{ margin: 0, paddingLeft: 20 }}>
          <li style={li}><b>บัญชีฟรี</b>: ใช้ถามวิธีแก้ / ขอ SQL ได้ แล้วนำไปรันใน Dataflare เอง</li>
          <li style={li}><b>ให้ Claude เข้าเครื่องแก้ให้</b> (computer use): ต้องใช้ Claude แพลนที่มี computer use + แอป Claude Desktop บนเครื่องที่มี Dataflare</li>
          <li style={li}>บอก Claude ให้ใช้ <b>user id ของตัวเอง</b> ใน updated_by (skill ไม่รู้ id ของแต่ละคน)</li>
          <li style={li}>กติกาเดิมยังใช้: back up ก่อนแก้ทุกครั้ง, แก้เฉพาะ AWB ที่มีเคส, เรื่องใบเสร็จ / error ใหม่ ส่งผู้พัฒนา</li>
        </ul>
      </div>
    </div>
  );
}

export default function WmsToolkit() {
  const { c } = useTheme();
  const [tab, setTab] = useState("ffm");
  const tabs = [["ffm", "ตรวจ FFM"], ["amend", "⚖️ แก้น้ำหนัก"], ["sop", "SOP"], ["sql", "SQL template"], ["skill", "🤖 Claude Skill"]];
  const chip = (on) => ({ padding: "7px 14px", borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
    whiteSpace: "nowrap", border: `1px solid ${on ? c.ink : c.border}`, background: on ? c.ink : c.card, color: on ? c.onInk : c.text500 });
  return (
    <div style={{ marginTop: 12 }}>
      <div style={{ fontSize: 12, color: c.text400, background: c.card, border: `1px solid ${c.border}`, borderRadius: 10, padding: "8px 12px", marginBottom: 10, lineHeight: 1.6 }}>
        ⚠️ query ในหน้านี้แก้ข้อมูลจริงของ WMS — ค้นดูก่อนทุกครั้ง และ back up ก่อนลบ
      </div>
      <div style={{ display: "flex", gap: 6, marginBottom: 12, overflowX: "auto" }}>
        {tabs.map(([k, l]) => <button key={k} onClick={() => setTab(k)} style={chip(tab === k)}>{l}</button>)}
      </div>
      {tab === "ffm" && <FfmChecker c={c} />}
      {tab === "sop" && <SopList c={c} />}
      {tab === "amend" && <AmendHelper c={c} />}
      {tab === "sql" && <SqlTemplates c={c} />}
      {tab === "skill" && <SkillDownload c={c} />}
    </div>
  );
}
