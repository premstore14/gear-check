# บรีฟส่งต่องาน: Gear Check (ระบบอุปกรณ์ + คิวทีมงานกองถ่าย)

> สำหรับ AI/นักพัฒนาที่ทำต่อ อ่านไฟล์นี้ก่อนแก้โค้ด

## 1. ภาพรวม
เว็บแอป (PWA) สำหรับสตูดิโอผลิตวิดีโอ/MV "Banana Sound Studio" ใช้งานภาษาไทยทั้งหมด
- **อุปกรณ์**: สแกน QR/บาร์โค้ดเช็ก "ออกกอง / เก็บกลับ" ต่องาน, ทำป้ายพิมพ์ Niimbot (B21 Pro 300dpi, ม้วน 40×20 และ 50×80), ใบเบิก–คืน PDF
- **ยืม–คืน**: ปฏิทิน, คำขอยืมจากคนนอก (หน้า borrow.html ไม่ต้องล็อกอิน), จำนวนต่อชิ้น, ชุดอุปกรณ์ (Set)
- **คิวทีมงาน**: ตารางคิว 14 วัน, มอบหมายงาน, ทีมงานกดรับ/ปฏิเสธผ่านลิงก์ส่วนตัว (crew.html?t=TOKEN ไม่ต้องล็อกอิน), Call Sheet (พิมพ์/PDF/ส่ง LINE), หมุด Google Maps, ติดตามความคืบหน้า (ขั้นตอน + รายการสิ่งที่ต้องทำ, บอร์ดลากวาง)
- **หน้าจ้างงาน** (hire.html): ลูกค้าเห็นแค่ "ว่าง/ติดคิว" ไม่เห็นรายละเอียดงาน เลือกทีม + อุปกรณ์/ชุด + คิว (1 คิว = 12 ชม. 06:00–18:00, ครึ่งคิว 6 ชม., เกินนับ OT)
- **แบรนด์**: ชื่อ/โลโก้/สีหลัก ตั้งได้ (settings.accent) ใช้ทุกหน้า
- ผู้ใช้แสดงเป็น **ชื่อเล่น/ชื่อจริง** แทนอีเมล

## 2. ที่อยู่ระบบ
- โค้ด: GitHub `premstore14/gear-check` (branch `main`) — push แล้ว Netlify deploy อัตโนมัติ
- โฮสต์: Netlify (โปรเจกต์ `celadon-kitsune-9643ee`, อาจเปลี่ยนชื่อแล้ว)
- ฐานข้อมูล: Supabase project `rkesrqlxvmrodfpmnzrg` (ap-northeast-1), URL/คีย์ publishable อยู่ใน `js/config.js`
- **ห้าม** ใส่ service_role / secret key ในโค้ดหรือขอจากผู้ใช้ สิทธิ์ทั้งหมดคุมด้วย RLS + ฟังก์ชัน SECURITY DEFINER

## 3. เทคโนโลยี
- HTML/CSS/JS ล้วน ไม่มี build step (ไม่มี npm, ไม่มี framework) ไฟล์ static ทั้งหมด
- supabase-js 2.110.0 (UMD จาก jsDelivr), html5-qrcode 2.3.8, zxing-wasm 2.1.2, JsBarcode 3.11.6, qrcodejs 1.0.0, JSZip 3.10.1, html2canvas 1.4.1, jsPDF 2.5.1
- ฟอนต์: ระบบ Apple ก่อน แล้ว fallback IBM Plex Sans Thai (Google Fonts) สำหรับ Windows
- Service worker `sw.js` — **ทุกครั้งที่แก้ไฟล์ ให้เพิ่มเลข CACHE (`gearcheck-vNN`)** ตอนนี้ v23

## 4. โครงสร้างไฟล์
```
index.html        แอปหลัก (ต้องล็อกอิน) แท็บ: สแกน · เช็กลิสต์ · ยืม · ทีม · อุปกรณ์ · ป้าย
borrow.html       หน้าขอยืมสำหรับคนนอก            js/borrow.js
hire.html         หน้าจ้างทีมงานสำหรับลูกค้า        js/hire.js
crew.html         ลิงก์ส่วนตัวทีมงาน (?t=token)      js/crew.js
js/app.js         ตรรกะแอปหลักทั้งหมด (IIFE ไฟล์เดียว ~1,700 บรรทัด)
js/picker.js      ตัวเลือกวัน/เวลาภาษาไทย แทน input[type=date|time] ทุกช่องอัตโนมัติ
js/brand.js       ใส่สี/โลโก้แบรนด์ในหน้าสาธารณะ
js/config.js      SUPABASE_URL + publishable key
css/app.css       สไตล์หลัก (โทเคนแบบ iOS, โหมดมืด, เลย์เอาต์คอม ≥1000px อยู่ท้ายไฟล์)
css/borrow.css    หน้าสาธารณะ (borrow/hire)     css/crew.css  หน้าทีมงาน
supabase/schema.sql             สคีมารวมทั้งหมด (รันซ้ำได้)
supabase/update-2..6-*.sql      ไฟล์อัปเดตแยก (รันแล้วทั้งหมดบนโปรเจกต์จริง)
README-TH.md                    คู่มือผู้ใช้ภาษาไทย
```

## 5. ฐานข้อมูล (public schema)
| ตาราง | หมายเหตุ |
|---|---|
| profiles | id=auth.uid, email, role (admin/staff/none), nickname, full_name |
| members | email→role, nickname, full_name (admin เพิ่มก่อนสมัครได้) |
| items | id, name, cat, code (unique), qty |
| jobs, checks | งานเช็กอุปกรณ์ออกกอง/เก็บกลับ (day, day_end, call_time, wrap_time, item_ids) |
| loans, signatures | การยืม (data jsonb เก็บ fromT/toT/log/qty/contact/reply) |
| settings (id=1) | data jsonb: org, dept, phone, logo, accent, contacts[], contactNote, ตั้งค่าป้าย/เอกสาร |
| requests | คำขอยืมจากคนนอก (qty, contact, reply, alt) |
| kits | ชุดอุปกรณ์ items {item_id: จำนวน}, is_public |
| crew | ทีมงาน (name=ชื่อเล่น, full_name, position, phone, line, color, is_public, active, token uuid) |
| crew_jobs | งานทีม: title, client, place, day, day_end, start_time, end_time, status (confirmed/tentative/cancelled), items {id:qty}, sheet jsonb (map, parking, hospital, dress, schedule[], calls{crew_id:time}), stage (plan/prep/shoot/post/review/done), tasks[] ({id,t,who,due,done,at,by}) |
| crew_assign | job_id+crew_id, status (pending/accepted/declined), reason |
| hire_requests | คำขอจ้าง: crew[], items{}, kits[], contact, reply, status |

RLS: `is_member()` อ่าน/แก้ทั่วไป, `is_admin()` แก้ items/settings/members/crew/kits และลบ
ฟังก์ชันสาธารณะ (anon เรียกได้): `public_catalog`, `public_brand`, `submit_request`, `request_status`, `crew_public`, `submit_hire`, `hire_status`, `crew_me(token)`, `crew_respond`, `crew_task`; ผู้ล็อกอิน: `set_my_name`
**กฎ**: หน้าสาธารณะเข้าถึงข้อมูลผ่านฟังก์ชันเหล่านี้เท่านั้น ห้ามเปิดตารางให้ anon; ถ้าเพิ่มคอลัมน์/ฟังก์ชันใหม่ เขียนเป็น `supabase/update-N-xxx.sql` แบบรันซ้ำได้ แล้วต่อท้าย schema.sql ด้วย

## 6. รูปแบบโค้ดที่ใช้
- app.js: state หลัก `S` (items/jobs/loans/settings) ซิงก์แบบ diff กับ Supabase (`rowsOf`, `syncNow`, `pullAll`) + realtime; ส่วนคิวทีม (`CR`, `loadCrew`, `renderCrew`, `cjEdit`, `cjDetail`, `hireDetail`, `kitEdit`, `gearPicker`, `callSheetText`, `openCallSheet`) เรียก Supabase ตรง ๆ
- ป๊อปอัป: ใช้ `sheet({html,bind,wide})` / `confirmSheet()` ห้ามใช้ alert/confirm/prompt
- ข้อความจากผู้ใช้ต้องผ่าน `esc()` ก่อนใส่ HTML ทุกครั้ง
- ตัวช่วยเวลา: `tsOf(day,"HH:MM")`, `tSpan`, `durTxt`, `fD`, `dstr`, `addD`, `pd`
- คีย์ลัดคอม: Alt+1–6 สลับแท็บ; หน้าสแกนรับเครื่องสแกน USB ได้ทันที

## 7. การทดสอบที่ใช้มา
Playwright + mock supabase-js (เก็บใน localStorage) และ Postgres ในเครื่องพร้อม stub `auth.users`/`auth.uid()` สำหรับทดสอบ SQL ก่อนขึ้นจริง ทดสอบทั้งคอม 1440px / มือถือ 390px / โหมดมืด

## 8. ข้อจำกัดที่รู้อยู่
- แท็บยืมในแอปเช็กชนแบบ "ทั้งรายการ" ยังไม่นับจำนวนชิ้นที่เหลือ (หน้าสาธารณะนับแล้ว)
- ทีมงานบล็อกวันไม่ว่าง/วันลาเองยังไม่ได้ (หัวหน้าลงเป็นงานแทน)
- ไม่มีแจ้งเตือน push/LINE/อีเมลอัตโนมัติ
- เวอร์ชัน artifact เก่าใน Claude ไม่ได้อัปเดตแล้ว ใช้เว็บ Netlify เป็นหลัก

## 9. งานที่เสนอให้ทำต่อ (เรียงตามความคุ้ม)
1. ใบเสนอราคา/ใบแจ้งหนี้: เรทค่าตัวต่อคิว/ตำแหน่ง + ค่าเช่าอุปกรณ์/ชุดต่อวัน คำนวณจากคำขอจ้าง ออก PDF
2. ทีมงานบล็อกวันไม่ว่างเองผ่าน crew.html
3. แจ้งเตือน: LINE Messaging API หรืออีเมล (ต้องใช้ Supabase Edge Function + secret ฝั่งเซิร์ฟเวอร์ ห้ามใส่ใน client)
4. สถานะซ่อมบำรุงอุปกรณ์ (ส่งซ่อม = ไม่ให้ยืม/จอง)
5. แท็บยืมในแอปนับจำนวนชิ้นตาม qty

## 10. สไตล์การทำงานกับเจ้าของ (เปรม)
- ตอบสั้น ตรงประเด็น ภาษาไทย
- ชอบ UI ทันสมัยสไตล์ Apple มีเอกลักษณ์ ใช้งานบนคอมได้ดี
- ทุกครั้ง: ทดสอบก่อน push, เพิ่มเลข cache ใน sw.js, บอกว่าต้องรัน SQL ไหม

## 11. อัปเดต Workflow แยกทีมและป้าย Unique
- `js/workflow.js` เป็นกฎร่วมของแอปหลักและลิงก์ทีมงาน โหลดก่อน app.js/crew.js
- `crew_jobs.workflow_type`: production / post / full; `production_stage`: plan/prep/shoot/handoff/done; `post_stage`: waiting/edit/review/delivery/done
- `stage` เดิมยังอยู่เพื่อรองรับ client เก่าและการกรองงาน มี trigger `sync_crew_workflow` คำนวณจากขั้นตอนแยกทีม
- `crew_assign.department`: production / post / both (งานเก่าเป็น both)
- `tasks[].department`: production / post / shared (รายการเก่าที่ไม่มีค่านี้ถือเป็น shared)
- `crew_me` กรองรายการตามทีม และ `crew_task` ตรวจ token, การรับงาน, ทีม, ผู้รับผิดชอบ, สถานะยกเลิก ก่อนบันทึก
- `supabase/update-7-workflows.sql` รันก่อน frontend v23 และต่อท้าย schema.sql แล้ว งานเก่าเก็บสถานะและรายการเดิมครบ
- บอร์ดติดตามแยกทีม แต่วันเวลาจองคิวยังคงอยู่ระดับงาน กำหนดส่งรายการตั้งแยกกันได้
- `js/labels-unique.js`: renderer ป้ายใหม่แบบสเลต ขาวดำล้วน มี quiet zone และ PNG pHYs ตามความละเอียดเครื่อง; preview/ดาวน์โหลดใช้ renderer เดียวกัน
- สไตล์ป้าย `unique` เป็นค่าเริ่มต้นสำหรับเครื่องที่ยังไม่เคยเลือกสไตล์ ตัวเลือกเดิมยังอยู่
- ตรวจด้วย Node (`tests/workflow.test.cjs`), Playwright + mock Supabase (1440/390px + dark), Postgres ผ่าน PGlite (schema/migration รันซ้ำ + สิทธิ์ RPC), jsQR/ZXing ถอดรหัส PNG ที่ส่งออกจริงทั้งสองขนาด

