# Query สำเร็จรูป (WMS / schema aotga)

แทน `<prefix>` `<awb>` `<id>` ด้วยค่าจริง · ทุก query ในไฟล์นี้อ่านอย่างเดียว ยกเว้นหัวข้อ "แก้"

## Back up ทุกตารางของ AWB (ขาออก) → Export JSON

ได้ 1 แถวต่อ 1 ตาราง (คอลัมน์ j เป็น XML ของทุกแถว) — เก็บครบทุกคอลัมน์ รวม id เดิม

```sql
SELECT * FROM (
  SELECT 'awb:'||c.table_name t,
         query_to_xml(format('SELECT * FROM aotga.%I WHERE awb = %L', c.table_name, '<awb>'), true, false, '')::text j
  FROM information_schema.columns c
  WHERE c.table_schema='aotga' AND c.column_name='awb' AND c.table_name LIKE 'kn_cargo_%'
  UNION ALL
  SELECT 'exbk:'||c.table_name,
         query_to_xml(format('SELECT * FROM aotga.%I WHERE booking_id IN (SELECT id FROM aotga.kn_cargo_bookings WHERE prefix=''<prefix>'' AND awb=''<awb>'')', c.table_name), true, false, '')::text
  FROM information_schema.columns c
  WHERE c.table_schema='aotga' AND c.column_name='booking_id' AND c.table_name LIKE 'kn_cargo_%'
) z WHERE j <> '';
```

ขาเข้า: เปลี่ยน `kn_cargo_bookings` เป็น `kn_cargo_in_bookings` ในส่วน booking_id

Back up เฉพาะบาง booking (เช่น ก่อนลบ booking ซ้ำ) + นับแถวต่อตาราง:
```sql
SELECT t, (length(j)-length(replace(j,'<row>','')))/5 n, j FROM (
  SELECT c.table_name t, query_to_xml(format('SELECT * FROM aotga.%I WHERE booking_id IN (<id1>,<id2>)', c.table_name), true, false, '')::text j
  FROM information_schema.columns c
  WHERE c.table_schema='aotga' AND c.column_name='booking_id' AND c.table_name LIKE 'kn_cargo_%'
  UNION ALL
  SELECT 'bookings', query_to_xml('SELECT * FROM aotga.kn_cargo_bookings WHERE id IN (<id1>,<id2>)', true, false, '')::text
) z WHERE j <> '' ORDER BY 1;
```

## หาตารางที่มีคอลัมน์ที่ต้องการ

```sql
SELECT table_name, string_agg(column_name, ', ' ORDER BY ordinal_position) cols
FROM information_schema.columns
WHERE table_schema='aotga' AND table_name IN (
  SELECT table_name FROM information_schema.columns
  WHERE table_schema='aotga' AND (column_name ILIKE '%receipt%' OR column_name ILIKE '%invoice%'))
GROUP BY 1;
```

## ดู booking ทุกตัวในเที่ยวบิน (เช็กสถานะไม่เท่ากัน / Re-Open ไม่ได้)

```sql
SELECT b.id, b.prefix||'-'||b.awb awb, b.piece, b.mvt_status, b.split_status,
       (SELECT count(*) FROM aotga.kn_cargo_shipments s WHERE s.booking_id=b.id) ships
FROM aotga.kn_cargo_bookings b JOIN aotga.kn_cargo_booking_routings r ON r.booking_id=b.id
WHERE r.flight_id=<flight_id>;
```

## รายละเอียดต่อ booking (ก่อนรวม / ลบ booking ซ้ำ)

```sql
SELECT b.id, b.mvt_status m, b.created_by cb, b.created_at::text ca,
  (SELECT count(*) FROM aotga.kn_cargo_booking_customers x WHERE x.booking_id=b.id) cu,
  (SELECT count(*) FROM aotga.kn_cargo_booking_flights x WHERE x.booking_id=b.id) bf,
  (SELECT count(*) FROM aotga.kn_cargo_preman_history_details x WHERE x.booking_id=b.id) pm,
  (SELECT count(*) FROM aotga.kn_cargo_message_centers x WHERE x.booking_id=b.id) mc,
  (SELECT string_agg(w.id||':'||w.piece||'/'||w.weight||'/'||w.volume,' ') FROM aotga.kn_cargo_booking_warehouses w WHERE w.booking_id=b.id) wh
FROM aotga.kn_cargo_bookings b WHERE b.id IN (<ids>) ORDER BY 1;

SELECT * FROM aotga.kn_cargo_transit_history_details WHERE to_out_booking_id IN (<ids>);
```

## แก้ (ใช้หลัง back up เท่านั้น)

ย้าย routing (Partial):
```sql
UPDATE aotga.kn_cargo_booking_routings SET flight_id=<ใหม่>, updated_at=now(), updated_by=<user id>
WHERE id=<routing id> AND booking_id=<booking id> AND flight_id=<เดิม>
RETURNING id, booking_id, flight_id;
```

แก้ยอดคลังของ Newest + ย้าย routing ในคำสั่งเดียว (เก็บค่าเดิมไว้ในผลลัพธ์):
```sql
WITH o AS (SELECT volume::text v FROM aotga.kn_cargo_booking_warehouses WHERE id=<wh id>),
a AS (UPDATE aotga.kn_cargo_booking_routings SET flight_id=<ใหม่>, updated_at=now(), updated_by=<user id>
      WHERE id=<routing id> AND booking_id=<newest id> AND flight_id=<เดิม> RETURNING id::text i, booking_id::text b),
w AS (UPDATE aotga.kn_cargo_booking_warehouses SET piece=<ชิ้น>, weight=<กก.>,
        volume=round(((SELECT volume FROM aotga.kn_cargo_booking_warehouses WHERE id=<wh ยอดเต็มของแม่>)*<ชิ้น>/<ชิ้นเต็ม>)::numeric,3),
        updated_at=now(), updated_by=<user id>
      WHERE id=<wh id> AND booking_id=<newest id> AND piece=<ชิ้นเดิม> RETURNING id::text i, piece||'/'||weight||'/'||volume b)
SELECT 'r' t,* FROM a UNION ALL SELECT 'w',* FROM w UNION ALL SELECT 'old',v,'' FROM o;
```

รวม booking ซ้ำเข้า Newest แล้วลบตัวซ้ำ (ตัวอย่างเคส 881-26564020):
```sql
WITH td AS (UPDATE aotga.kn_cargo_transit_history_details SET to_out_booking_id=<keep id>
            WHERE id=<td id> AND to_out_booking_id=<dup id> RETURNING 'td'::text t, id),
w  AS (UPDATE aotga.kn_cargo_booking_warehouses SET piece=<รวม>, weight=<รวม>, volume=<รวม>, updated_at=now(), updated_by=<user id>
       WHERE id=<wh id ของ keep> AND booking_id=<keep id> RETURNING 'w'::text t, id),
d1 AS (DELETE FROM aotga.kn_cargo_booking_customers        WHERE booking_id IN (<dup ids>) RETURNING 'cu'::text t, id),
d2 AS (DELETE FROM aotga.kn_cargo_booking_flights          WHERE booking_id IN (<dup ids>) RETURNING 'bf'::text t, id),
d3 AS (DELETE FROM aotga.kn_cargo_booking_routings         WHERE booking_id IN (<dup ids>) RETURNING 'ro'::text t, id),
d4 AS (DELETE FROM aotga.kn_cargo_booking_warehouses       WHERE booking_id IN (<dup ids>) RETURNING 'wh'::text t, id),
d5 AS (DELETE FROM aotga.kn_cargo_preman_history_details   WHERE booking_id IN (<dup ids>) RETURNING 'pm'::text t, id),
d6 AS (DELETE FROM aotga.kn_cargo_bookings WHERE id IN (<dup ids>) AND mvt_status IN ('RCT','ACC') RETURNING 'bk'::text t, id)
SELECT t, count(*) n, string_agg(id::text, ',') ids FROM (
  SELECT * FROM td UNION ALL SELECT * FROM w UNION ALL SELECT * FROM d1 UNION ALL SELECT * FROM d2
  UNION ALL SELECT * FROM d3 UNION ALL SELECT * FROM d4 UNION ALL SELECT * FROM d5 UNION ALL SELECT * FROM d6) z
GROUP BY 1;
```
ถ้า error foreign key → ทั้งคำสั่งถูกยกเลิก ไม่มีอะไรเปลี่ยน → ดูชื่อตารางใน error แล้วจัดการตารางนั้นก่อน

## คืนข้อมูลจากไฟล์ back up

```sql
INSERT INTO aotga.<ตาราง> SELECT * FROM jsonb_populate_record(NULL::aotga.<ตาราง>, '<row_json>'::jsonb);
```
คืนตามลำดับแม่ก่อนลูก: booking → routing / booking_flight / warehouse / customers → shipment → อื่นๆ
