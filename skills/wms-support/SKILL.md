---
name: wms-support
description: Fix WMS / CargoWorks air-cargo support cases (HKT station, schema aotga) directly in the PostgreSQL database through Dataflare — Partial Shipment / Split / Newest, move AWB to another flight, T/S (transhipment), duplicate bookings, AWB number changes, import FFM / HAWB / D/O / breakdown. Use whenever a CargoWorks "Request for Support" case screenshot, an AWB fix request, or a WMS data question arrives.
---

# WMS Support (CargoWorks) — แก้เคสในฐานข้อมูลผ่าน Dataflare

ทีม Metthier รับเคสจากหน้างาน (สนามบินภูเก็ต HKT) ผ่านหน้า **Request for Support** ของ CargoWorks
แล้วแก้ข้อมูลในฐานข้อมูล WMS (PostgreSQL, schema `aotga`) ด้วยโปรแกรม **Dataflare**
SOP ฉบับเต็มทุกเคสอยู่ใน `references/sops.md` · query สำเร็จรูปอยู่ใน `references/queries.md` — เปิดอ่านเมื่อเจอเคสที่ตรงกัน

## 1. อ่านเคส

ภาพเคสจากหน้างานมีช่องเหล่านี้ — อ่านให้ครบก่อนลงมือ:
- **Cargo Type**: Import (ขาเข้า) / Export (ขาออก) → บอกว่าใช้ตาราง `kn_cargo_in_*` หรือ `kn_cargo_*`
- **Steps that have been taken / Category**: เช่น Partial Shipment, Delivery Order, Other
- **Flight No / Flight Date** (เวลาไทย) และ **MAWB** (prefix-awb เช่น 157-88514624)
- **Details / Issue**: สิ่งที่หน้างานขอ — ยอด ชิ้น/กก. และเที่ยวบินปลายทาง (เช่น "ย้าย 105 pcs / 834 kgs จาก QR843 08DEC ไป QR847 11DEC")

## 2. กติกาที่ห้ามข้าม

1. **Back up ก่อนแก้ทุกครั้ง** ที่แก้หลายแถวหรือลบ → Export ผลเป็น JSON (ดูข้อ 4) · แก้ค่าเดียวที่รู้ค่าเดิม ให้จดค่าเดิมไว้ในสรุปเคส
2. `updated_by` / `created_by` = **user id ของคนที่แก้** (ของ Sayan = 135 — คนอื่นใช้ id ของตัวเอง ถามผู้ใช้ก่อนถ้าไม่รู้)
3. แก้เฉพาะ AWB ที่หน้างานเปิดเคสมาเท่านั้น — เจอ AWB อื่นผิดแบบเดียวกันให้แจ้ง แต่ไม่แก้
4. **ห้ามแก้ awb / prefix ใน `kn_cargo_handling_ratings`** เพื่อย้าย invoice (ผู้พัฒนาบอกว่าผิด)
5. ใบเสร็จ / invoice ออกผิด, error ที่ไม่เคยเจอ (เช่น Something Wrong ที่ไม่รู้สาเหตุ) → **ส่งผู้พัฒนา (พี่บิว / LINE "My Life")** อย่าเดาแก้เอง
6. ใช้ `UPDATE … WHERE id = X AND <ค่าเดิม>` เสมอ (เช่น `AND flight_id = 753400`) และ `RETURNING` ผลลัพธ์ — กันแก้ผิดแถว / กันแก้ซ้ำ
7. หลายตารางในงานเดียว → รวมเป็นคำสั่งเดียวด้วย `WITH … AS (UPDATE/DELETE … RETURNING)` — ถ้า error ระบบยกเลิกทั้งคำสั่ง ไม่มีอะไรเปลี่ยนครึ่งๆ กลางๆ
8. ไม่แตะการตั้งค่าระบบ / network และไม่พิมพ์รหัสผ่านใดๆ — ถ้าต้องล็อกอิน ให้ผู้ใช้ทำเอง
9. ผู้ใช้บอก "ค้นได้แต่อย่าแก้" = อ่านอย่างเดียว

## 3. ลำดับการทำงานทุกเคส

1. **ค้น** ข้อมูลปัจจุบันของ AWB + เที่ยวบินเดิม / ใหม่ (query ภาพรวมในข้อ 5)
2. **คิดยอด** แล้วเทียบกับที่หน้างานแจ้ง — ไม่ตรงหรือแปลก (booking ซ้ำ, เที่ยวปลายทาง departed แล้ว) ให้บอกผู้ใช้ก่อน
3. **Back up** (Export JSON) → 4. **แก้** ในคำสั่งเดียว → 5. **ค้นซ้ำ** ให้ถูกทุกแถว
6. **สรุปเป็นภาษาไทย** ตามแบบในข้อ 8 แล้วบอกหน้างาน "ปิดหน้าจอแล้วเปิดใหม่"

## 4. Dataflare (และ computer use)

- เปิด Dataflare → ดับเบิลคลิก connection **WMS** (อย่าใช้ "WMS Training") → เมนู Query → **SQL Query**
- ต้องอยู่ในเครือข่ายออฟฟิศ หรือเปิด FortiClient VPN ก่อน (ให้ผู้ใช้ทำเอง)
- Sidebar ขึ้น schema `public` เป็นค่าเริ่มต้น — ไม่เป็นไร query ใส่ `aotga.` นำหน้าชื่อตารางเสมอ
- ล้าง editor: Ctrl+A แล้ว Delete (กด 2 รอบถ้ายังเหลือ) · รัน: **Ctrl+Enter** = Run Current Statement · ถ้า error IO 10054 ให้ใช้ปุ่ม Run ▸ Run Current Statement
- Export: ไอคอนดาวน์โหลดมุมขวาล่างของผลลัพธ์ → เลือก **JSON** → Export → พิมพ์ path เต็มในช่อง File name (เช่น `C:\Users\<user>\Desktop\back up wms\backup_partial_157-88514624_20261211.json`) → Enter
- หลัง Export หน้าต่าง File Explorer จะเด้งมาแย่ง focus → ปิดทิ้งก่อนพิมพ์ต่อ
- ชื่อไฟล์: `backup_<ชนิด>_<prefix-awb>_<เที่ยว/วันที่>_<yyyymmdd>.json` · ไฟล์ดูอย่างเดียว: `inspect_…json`
- Dataflare อาจรีสตาร์ตเอง → เปิด connection WMS และ SQL Query ใหม่

### ทำผ่าน AnyDesk (Dataflare ของอีกเครื่อง)
- Clipboard ไม่ข้ามเครื่อง และ Ctrl+A / Ctrl+V / Ctrl+Enter อาจไม่ถึงเครื่องปลายทาง
- พิมพ์ query **ทีละช่วงไม่เกิน ~15 ตัวอักษร** (ยาวกว่านั้นเครื่องมือจะวางผ่าน clipboard แล้วหาย) · ล้าง editor ด้วย Ctrl+End แล้ว Backspace ซ้ำๆ
- รันด้วยปุ่ม **Run ▸ Run Current Statement** แทนคีย์ลัด
- **ยัง Export back up ก่อนแก้เหมือนเดิม** — เซฟในเครื่องปลายทาง แล้วระบุชื่อไฟล์ในสรุป

## 5. โครงสร้างข้อมูลหลัก

**ขาออก (Export)** — `kn_cargo_bookings` (prefix, awb, split_status, ref_split, ref_group, ref_transhipment, mvt_status, is_active)
- ลูก: `booking_routings` (flight_id = เที่ยวที่จะขึ้น), `booking_warehouses` (ยอดในคลัง piece/weight/volume), `booking_customers` (3 แถว), `booking_flights`, `booking_dimensions`, `preman_history_details`, `re_routing_histories`, `shipments` (ของที่ manifest แล้ว)
- shipment → `kn_cargo_manifests.imp_msg_id` → `kn_cargo_imp_messages.flight_id` (manifest ไม่มีคอลัมน์ flight_id)
- Split: ตัวแม่ `split_status = 'Splited'` · ส่วนที่เหลือ `split_status = 'Newest'`, `ref_split` = id ตัวแม่
- **ยอดที่เหลือ = ยอดรวม AWB − ผลรวม shipment ที่บินไปแล้ว**
- T/S: `kn_cargo_transit_history_details.to_out_booking_id` ชี้ booking ขาออก (FK — ลบ booking ไม่ได้ถ้ายังถูกชี้)

**ขาเข้า (Import)** — `kn_cargo_in_bookings` → `in_booking_routings`, `in_booking_flights`, `in_shipments`, `in_breakdowns`, `in_booking_customers` (ต้องมี Shipper / Consignee / Agent), `in_booking_hawbs` (+ `in_booking_hawb_customers`), `in_awb_delivery_orders`, `in_delivery_orders`

**เที่ยวบิน** — `kn_cargo_flights` (airline_prefix, flight_no, type M/A, std/sta/atd เป็น **UTC = เวลาไทย − 7 ชม.**, dep_at = กด departed แล้ว)
- airline_prefix ตามเลข AWB: QR 157, SU 555, TK 235, G9 514, DE 881, PG 829, CA 999 …
- เที่ยว ad-hoc (type A) อาจมีซ้อนกับเที่ยวปกติวันเดียวกัน → ดูให้ดีว่าจะใช้ id ไหน

**บิล** — `kn_cargo_handling_ratings` (invoice_no, reciept_no, receipt_org_url), `kn_cargo_handling_invoice_histories`

## 6. Query ภาพรวม AWB (ขาออก) — ใช้ทุกเคส

```sql
SELECT b.awb a, b.id, b.split_status s, b.mvt_status m, b.ref_split rs, r.id rid, r.flight_id fid,
  f.flight_no||'/'||to_char(f.std AT TIME ZONE 'Asia/Bangkok','DDMON')||CASE WHEN f.dep_at IS NULL THEN '' ELSE ' D' END fl,
  (SELECT string_agg(w.id||':'||w.piece||'/'||w.weight||'/'||w.volume,' ') FROM aotga.kn_cargo_booking_warehouses w WHERE w.booking_id=b.id) wh,
  (SELECT string_agg(s.piece||'/'||s.weight||'@'||im.flight_id,' ') FROM aotga.kn_cargo_shipments s
     JOIN aotga.kn_cargo_manifests m ON m.id=s.manifest_id LEFT JOIN aotga.kn_cargo_imp_messages im ON im.id=m.imp_msg_id
     WHERE s.booking_id=b.id) sh
FROM aotga.kn_cargo_bookings b
LEFT JOIN aotga.kn_cargo_booking_routings r ON r.booking_id=b.id
LEFT JOIN aotga.kn_cargo_flights f ON f.id=r.flight_id
WHERE b.prefix='<prefix>' AND b.awb='<awb>' ORDER BY b.id;
```
`fl` ลงท้าย " D" = เที่ยวนั้น departed แล้ว · หาเที่ยวปลายทาง:
```sql
SELECT id, flight_no, type, (std AT TIME ZONE 'Asia/Bangkok')::text std_th, dep_at
FROM aotga.kn_cargo_flights WHERE airline_prefix='<prefix สายการบิน>' AND flight_no='<เลข>'
  AND std BETWEEN '<วันก่อน>' AND '<วันหลัง>' ORDER BY std;
```
Back up ทุกตารางของ AWB: ดู `references/queries.md`

## 7. สูตรแก้ที่เจอบ่อย

| เคส | วิธีแก้ |
|---|---|
| Partial / ย้ายส่วนที่เหลือไปเที่ยวอื่น | `UPDATE booking_routings SET flight_id=<ใหม่>` ของตัวที่ถือยอดที่เหลือ (ปกติคือ Newest) · ไม่ย้ายใบ pre-manifest เดิม · เที่ยวใหม่ต้องยังไม่ departed |
| หน้างานหา LPS (ส่วนที่เหลือ) ในหน้า Partial ไม่เจอ แต่ FPS ถูกแล้ว | `UPDATE bookings SET split_status=NULL` ของตัวแม่ (ที่เป็น Splited) แล้วให้หน้างานทำ Partial ใหม่เอง · **อย่า**ใส่ shipment / แก้ mvt_status เอง (พี่บิวแนะนำ, เคส 607-56821936 16/12/2569) |
| Newest ยอดคลังผิด (กด Partial ใส่ยอดผิด) | แก้ `booking_warehouses` ของ Newest = ยอดรวม − ที่บินแล้ว · volume คิดตามสัดส่วนยอดเต็ม |
| มีคนกด Re-route ตัวแม่ผิดเที่ยว | ย้อน routing ของตัวแม่กลับเที่ยวที่ถูก |
| AWB เดียวกันขึ้น 2 บรรทัดในเที่ยวเดียว / ขอรวมบิล | รวมยอดเข้า Newest → ถ้ามี transit_history_details ชี้ตัวที่จะลบ ให้ชี้มาตัวที่เก็บก่อน → ลบ booking ซ้ำ + customers / booking_flights / routings / warehouses / preman_history_details (ไม่ลบ message_centers) ในคำสั่งเดียว |
| T/S แล้วบินไม่ครบ แต่ไม่มี Newest | สร้าง Newest เอง (copy booking, Splited/Newest, routing ใหม่, warehouse ส่วนที่ค้าง, customers, booking_flights) |
| AWB เก่าโผล่วันใหม่ | มีคนแก้วันที่ของเที่ยว ad-hoc เก่ามาใช้ซ้ำ → ดู updated_by ของ flights · ถ้ามีแค่ AWB เก่าให้เลื่อน std/sta/atd กลับ |
| แก้เลข AWB | แก้ awb ใน booking (และ preman_history_details ถ้ามี) — ไม่แตะ handling_ratings |
| ใบเสร็จ / invoice ผิดแถว | อ่านอย่างเดียว + export → ส่งผู้พัฒนา (ต้อง gen PDF ใหม่) |

ถ้าเคสไม่ตรงตารางนี้ → เปิด `references/sops.md` หาหัวข้อที่ใกล้ที่สุด

## 8. สรุปหลังแก้ (ภาษาไทยเสมอ)

```
ย้าย <AWB> ส่วน <ชิ้น>/<กก.> ไป <เที่ยว/วันที่> แล้วครับ แก้ไป <n> แถว

**สิ่งที่แก้**
- <ตาราง> <id>: <ค่าเดิม> → <ค่าใหม่>

**สิ่งที่ไม่ได้แตะ**
- <booking แม่ / shipment ที่บินแล้ว / preman …>

**ข้อสังเกต** (ถ้ามี — เช่น เที่ยวเดิมถูกกด departed โดยไม่มีของ, booking ซ้ำ)

**ย้อนกลับ:** `UPDATE … SET <ค่าเดิม> WHERE id = …;`
ไฟล์ back up: <ชื่อไฟล์>
```
บอกหน้างานให้ปิดหน้าจอแล้วเปิดใหม่ และ Manifest ก่อนเวลาเที่ยวบินออก

## 9. เรียนรู้ต่อ

เคสที่สอนอะไรใหม่ → แจ้งผู้ดูแล (Sayan) ให้เพิ่มใน WMS Toolkit ของ ServiceLog (Knowledge Hub → 🛠 WMS Toolkit) แล้วดาวน์โหลด skill ใหม่จากหน้านั้น
