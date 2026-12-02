# ResFlow — คู่มือทำงานต่อสำหรับ Dev (ทดสอบจนใช้งานจริง)

> อัปเดต 1 ธ.ค. 2569 · อ้างโค้ดถึง commit `2c4bc4a`
> หน้าสาธิตสำหรับนำเสนอลูกค้า: [docs/overview/index.html](overview/index.html) (จำลองหน้าจอจริง กดได้ทีละขั้น)
> กติกาเขียนโค้ด: [CLAUDE.md](../CLAUDE.md) · แผนและสถานะ: [docs/PLAN.md](PLAN.md)

## สารบัญ
1. [สถานะตอนนี้และลำดับงาน](#1-สถานะตอนนี้และลำดับงาน)
2. [ตั้งเครื่องพัฒนา](#2-ตั้งเครื่องพัฒนา)
3. [วิธีทำงานแต่ละวัน](#3-วิธีทำงานแต่ละวัน)
4. [ชั้นของการทดสอบ](#4-ชั้นของการทดสอบ)
5. [ระยะ 1 · Go-live ด้วย QR ร้าน + ตรวจสลิป](#5-ระยะ-1--go-live-ด้วย-qr-ร้าน--ตรวจสลิป)
6. [ระยะ 2 · ทดสอบ Beam](#6-ระยะ-2--ทดสอบ-beam)
7. [ระยะ 3 · ขึ้น HQ บนคลาวด์จริง](#7-ระยะ-3--ขึ้น-hq-บนคลาวด์จริง)
8. [บันทึกผลและรายงานบั๊ก](#8-บันทึกผลและรายงานบั๊ก)
9. [ปัญหาที่เจอบ่อย](#9-ปัญหาที่เจอบ่อย)

---

## 1. สถานะตอนนี้และลำดับงาน

โค้ด P0–P6 เสร็จแล้ว แต่ยัง **ไม่เคยใช้งานจริงที่ร้าน** สิ่งที่เหลือคือทดสอบให้มั่นใจแล้วค่อยเปิดใช้ทีละขั้น

| ลำดับ | งาน | เป้าหมาย | ต้องรออะไร |
|---|---|---|---|
| **ระยะ 1** | Go-live ด้วย QR ร้าน + ตรวจสลิป และเงินสด | สาขานำร่องขายได้ทั้งวัน ไม่ต้องใช้บิลกระดาษ | เลขพร้อมเพย์ร้าน · เมนูและราคาจริงจากร้าน · ฮาร์ดแวร์ |
| **ระยะ 2** | เปิด Beam (PromptPay QR + Bolt) | ยืนยันเงินอัตโนมัติ ไม่ต้องตรวจสลิป | บัญชี Beam ของร้าน (ยังไม่มี) |
| **ระยะ 3** | ขึ้น HQ บนคลาวด์จริง (เฟสถัดไป) | เห็นยอดทุกสาขา · ใบ QR ผ่านเน็ตมือถือ | เลือกที่ host |
| ถัดไป | P7 โปรโมชัน + สะสมแต้มด้วยเบอร์โทร | — | ยังไม่เริ่ม ดู `docs/PLAN.md` |

ระยะ 2 และ 3 ทำขนานกันได้ แต่ **อย่าเปิด Beam ที่ร้านจริงก่อนระยะ 1 ผ่าน**

### MVP เฟส 1 ที่ตกลงกับลูกค้า
ตามสไลด์ "ขอบเขต MVP" ใน `นำเสนอระบบ-ResFlow.html` (แหล่งข้อมูล `presentation/`) เฟส 1 ต้องทำงานครบ 5 ขั้นในโหมดจ่ายก่อน (`PAY_FIRST`)

| ขั้น | ครอบคลุม | ทดสอบที่ |
|---|---|---|
| 1 สั่ง | ตู้สั่งอาหาร: เมนู ตัวเลือก ตะกร้า ทานที่ร้าน / กลับบ้าน | TC-S01 · S14 · S15 |
| 2 จ่าย | ตรวจสลิป หรือ Beam QR / EDC และเงินสด | ระยะ 1 (สลิป เงินสด) + ระยะ 2 (Beam) |
| 3 เข้าครัว | จอครัวแยกสถานี · ใบครัว · กดพร้อมเสิร์ฟ | TC-S09 · S10 · S17 |
| 4 ตัดยอด | ปิดบิล · นับเข้ายอดขายวันนี้ แยกตามช่องทาง | TC-S18 · S19 |
| 5 ส่งมอบ | จอเรียกคิวพร้อมเสียง · แคชเชียร์กดส่งมอบ | TC-S10 |

**เฟสถัดไป (ยังไม่ต้องส่งในเฟส 1):** เปิดโต๊ะ (สั่งหลายรอบจากใบ QR) · HQ หลายสาขา เมนูกลาง ราคาต่อสาขา (ระยะ 3) · โปรโมชันและสมาชิกด้วยเบอร์โทร (P7) · รายงานเทียบสาขา
โค้ดเปิดโต๊ะและ HQ มีอยู่แล้ว อย่าลบ แต่ไม่ต้องเปิดใช้ที่ร้านในเฟส 1

อุปกรณ์ชุดทดสอบเฟส 1: ตู้สั่งอาหาร 1 ตู้ + เครื่องพิมพ์ · จอครัว 1 จอ · แคชเชียร์ 1 จุด (เครื่องนี้เป็น branch server ด้วย) · จอเรียกคิว 1 จอ · เครื่อง EDC ถ้าทดสอบบัตร

### ของที่ยังรอจากร้าน (ตามเรื่องให้ด้วย)
- ราคาและชื่อเมนูจริง (ตอนนี้เป็นค่าตัวอย่างใน seed)
- เลขพร้อมเพย์ของร้าน (`RF_PROMPTPAY_ID`)
- ไฟล์เสียง TH/EN 32 ไฟล์ต่อภาษา ตามบทใน `docs/VOICE_SCRIPT.md` → วางที่ `app/audio/th|en/<id>.mp3` (ใช้เสียงผู้ชาย บทลงท้าย "ครับ" ทุกประโยค)
- ยืนยันรูปเมนู: เราทำด้วย Canva AI ไว้ที่ `app/img/menu/` (ครบ 27 รูป: เมนู 25 + กินที่ร้าน/กลับบ้าน 2) ร้านต้องดูว่าตรงกับจานจริง

---

## 2. ตั้งเครื่องพัฒนา

ต้องมี: Node 22 · Docker · Python 3 (ใช้ build artifact คีออสก์) · Chrome

```bash
cp .env.example .env
docker compose up -d db                       # PostgreSQL :5435 (db/user resflow, pw resflow_dev)
cd api && npm install
npm run migrate && npm run seed
npm run fetch-tessdata                        # ไฟล์ภาษา OCR ครั้งเดียว → data/tessdata/
npm run dev                                   # http://localhost:8080/app/login.html (--watch)
```

บัญชีเดโม: `admin` `manager` `cashier` `kitchen` `viewer` รหัส `demo` ทุกบัญชี

### ฐานสำหรับ integration test (ทำครั้งเดียว)
`npm run test:int` ต้องมีฐานเพิ่มอีก 2 ก้อน:
```bash
docker exec resflow-db psql -U resflow -d resflow -c "CREATE DATABASE resflow_hq_test"
docker exec resflow-db psql -U resflow -d resflow -c "CREATE DATABASE resflow_b2"
cd api
PGDATABASE=resflow_b2 RF_BRANCH_CODE=SIAM node src/db/migrate.js
PGDATABASE=resflow_b2 RF_BRANCH_CODE=SIAM node src/db/seed.js
```

### เครื่องมือจำลอง (ไม่ต้องมีของจริง)
| เครื่องมือ | คำสั่ง | ใช้ทำอะไร |
|---|---|---|
| Beam จำลอง | `npm run fake-beam` → http://127.0.0.1:8199 | ทดสอบ QR / Bolt / คืนเงิน / Beam ล่ม |
| เครื่องพิมพ์จำลอง | `node test/fake-printer.js 9100 out/` | ดูหน้าตาสลิปครัว ใบเสร็จ ใบ QR เป็นภาพ |
| HQ ในเครื่อง | `cd hq && npm start` → http://localhost:8090/hq/ | ทดสอบ sync / config / relay (ดู `docs/HQ.md`) |
| สาขาที่สอง | `PGDATABASE=resflow_b2 RF_BRANCH_CODE=SIAM PORT=8081 node src/server.js` | ทดสอบหลายสาขา |

---

## 3. วิธีทำงานแต่ละวัน

### 3.1 รอบการทำงาน
1. ดึงงานจาก issue
2. แตก branch ต่อเรื่อง เช่น `fix/slip-timeout` `test/phase1-tc-s07`
3. เขียนเทสต์ที่พังก่อน (ถ้าเป็นบั๊ก) → แก้ → เทสต์ผ่าน
4. ตรวจก่อน commit ([3.3](#33-ตรวจก่อน-commit)) → commit → push → เปิด PR
5. ถ้าเปลี่ยน flow หรือหน้าตาของหน้าจอ ต้องแก้ตัวจำลองใน `docs/overview/index.html` ด้วย (ฟังก์ชัน `v*` และ `SCN` ใน `<script>`) หน้านั้นเขียนให้ลูกค้าอ่าน ห้ามใส่ชื่อไฟล์ API หรือรหัสสถานะ
6. แนบผลทดสอบ (รหัส test case ที่ผ่าน) ใน PR

### 3.2 กติกาที่พลาดบ่อย (ฉบับเต็มอยู่ใน CLAUDE.md)
- **Migration ที่รันไปแล้วห้ามแก้** แม้แต่คอมเมนต์ ให้เพิ่มไฟล์ใหม่ `db/migrations/0NN_*.sql`
- **Setting key ใหม่** ต้องประกาศใน `shared/rf-settings.js` ก่อน อ่านผ่าน `settingsOf()` / `effectiveSettings()` เท่านั้น
- **`shared/`** ห้ามแตะ `window` `document` `fetch` `localStorage` `process` (ใช้ร่วมกันทั้ง browser, server, artifact)
- **สถานะออเดอร์** เปลี่ยนผ่าน `transition()` และผัง `shared/cf-flow.js` เท่านั้น `canGo()` ต้องส่ง mode ด้วยเสมอ
- **การจ่ายผ่าน provider** ทุกเส้นต้องจบที่ `settlePaid()` (`api/src/routes/orders.js`) ห้ามเขียน PAID เอง
- **ไฟล์ `cf-*`** มาจาก cafeflow ถ้าแก้บั๊กในไฟล์พวกนี้ ให้แจ้งกลับ cafeflow และ smartcheckout ด้วย
- **ไฟล์ใหม่** ใช้ prefix `rf-` · env ใช้ `RF_` · ชื่อที่คนเห็นสะกด "ResFlow"
- **หน้าที่ลูกค้าเห็น** ใช้ `app/css/rf-brand.css` ส่วนหน้า back-office ใช้ธีม AndamanTech · ไม่มีเงา · ไอคอน Lucide ห้าม emoji
- **`design-system-2/`** ห้ามแก้แม้แต่ไบต์เดียว

### 3.3 ตรวจก่อน commit
```bash
cd api && npm test && npm run test:int        # ⚠️ หยุด server dev ที่ชี้ฐาน resflow ก่อน (เทสต์จะไม่ยอมรันถ้าเจอ)
cd .. && python tools/build_kiosk_artifact.py --check
diff -r design-system/design-system design-system-2   # ต้องไม่มีผลลัพธ์
```
ถ้าแตะ migration หรือ route: `npm run migrate && npm run seed` แล้วลองสร้างออเดอร์จริงหนึ่งใบจากหน้าจอ
ถ้าแตะคีออสก์: `python tools/build_kiosk_artifact.py` เพื่อ build `dist/resflow-kiosk.html` ใหม่

### 3.4 รูปแบบ commit
หัวเรื่องภาษาไทยสั้นๆ ขึ้นต้นด้วยส่วนที่แก้ เช่น
```
payments: QR หมดเวลาแล้วเงินเข้าช้า ให้เข้าคิวตรวจของแคชเชียร์
test: TC-S14 ส่งซ้ำตอนสายหลุดไม่เกิดออเดอร์ซ้ำ
```

---

## 4. ชั้นของการทดสอบ

| ชั้น | คำสั่ง / วิธี | ครอบคลุม | ใครทำ / เมื่อไร |
|---|---|---|---|
| **Unit** | `cd api && npm test` | ตรรกะบริสุทธิ์ ไม่ต้องมีฐาน | ทุก commit |
| **Integration** | `npm run test:int` | API + PostgreSQL + Beam จำลอง + HQ ทดสอบ | ทุก commit ที่แตะ backend |
| **Manual บนจอ** | test case ใน [5.4](#54-test-case-ระยะ-1) | หน้าจอจริง กล้อง เครื่องพิมพ์ เสียง | ก่อนส่งแต่ละระยะ |
| **Field test** | สาขานำร่อง 1 วันเต็ม | คน + ของจริง + เน็ตห้าง | ปิดระยะ 1 |

### Unit test ที่มีอยู่ (`api/test/*.test.js`)
| ไฟล์ | ตรวจอะไร |
|---|---|
| `flow.test.js` | ผังสถานะ `CF_FLOW` / `CF_FLOW_OPEN_TABLE` |
| `slip-rules.test.js` | อ่านสลิป KBANK / SCB / อังกฤษ · กฎยอด เวลา หมดอายุ เลขอ้างอิงซ้ำ · อ่านไม่ออก = WARN |
| `emv.test.js` | สร้าง QR พร้อมเพย์ (EMV) |
| `visit-slip.test.js` | ใบ QR การเข้าร้าน ถอดกลับได้ URL เดิม |
| `beam.test.js` | ตัวเชื่อม Beam: สตางค์ ลายเซ็น idempotency |
| `relay-paths.test.js` | path ที่อนุญาตผ่าน HQ relay |
| `rf-settings.test.js` · `rf-i18n.test.js` | ค่าตั้ง 3 ชั้น · พจนานุกรมสองภาษา |

### Integration test ที่มีอยู่ (`api/test/int/*.int.test.js`)
| ไฟล์ | ตรวจอะไร |
|---|---|
| `payments.int.test.js` | Beam QR สำเร็จเข้าครัวครั้งเดียว · QR หมดเวลา · ยกเลิกแล้วเริ่มใหม่ · Bolt ปิดบิลโต๊ะ · Beam ล่ม QR ร้านกลับมา · คืนเงิน · ความลับไม่ออก outbox |
| `tables.int.test.js` | เปิดโต๊ะ · สั่งหลายรอบ · ขอเช็คบิล · ปิดโต๊ะ |
| `kiosk-offline.int.test.js` | ส่งซ้ำด้วย `clientUuid` เดิม |
| `multibranch.int.test.js` | id ไม่ชนข้ามสาขา |
| `hq-sync` · `hq-config` · `hq-relay` | outbox ขึ้น HQ · ค่าตั้งลงสาขา · ใบ QR และ webhook ผ่าน relay |

**ช่องว่างที่ควรเพิ่มเทสต์ในระยะ 1** (ยังไม่มี integration test ของเส้นทางสลิป):
- [ ] `POST /api/orders/:id/slip` ด้วยภาพสลิปตัวอย่าง → ได้ `REVIEW` / `RETRY` / `PAID` ตาม `slipMode`
- [ ] ครบ 3 ครั้งแล้วไม่ RETRY อีก ส่งคิวแคชเชียร์
- [ ] เลขอ้างอิงซ้ำข้ามออเดอร์ถูกปฏิเสธ
- [ ] `PAYMENT_TIMEOUT` แล้วยังส่งสลิปได้ (สถานะที่รับสลิปคือ `WAITING_PAYMENT` และ `PAYMENT_TIMEOUT`)

ภาพสลิปตัวอย่างให้เก็บที่ `api/test/fixtures/slips/` และ**ปิดเลขบัญชีและชื่อจริงก่อน commit**

---

## 5. ระยะ 1 · Go-live ด้วย QR ร้าน + ตรวจสลิป

### 5.1 วิธีทำงานของการตรวจสลิป (สรุป)
1. คีออสก์สร้างออเดอร์ `POST /api/orders {submitAs: WAITING_PAYMENT}` → server คิดราคาใหม่เอง
2. `POST /api/orders/:id/qr` → QR พร้อมเพย์ร้านฝังยอด (สร้างที่ server ไม่ใช้เน็ต) นับเวลา `qrTimeoutSec`
3. ลูกค้าโอนด้วยแอปธนาคาร แล้วยกสลิปให้กล้อง → `POST /api/orders/:id/slip`
4. `api/src/slip-ocr.js` อ่าน mini-QR (jsQR) + ข้อความ (Tesseract) แล้วใช้กฎใน `shared/cf-slip-rules.js`
   ยอดตรง · โอนหลังออก QR · ไม่เกินหมดอายุ +3 นาที · เลขอ้างอิงไม่ซ้ำ
5. ผล: `RETRY` (ถ่ายใหม่ ไม่เกิน 3 ครั้ง) / `REVIEW` (แคชเชียร์ตรวจที่ `cashier.html`) / `PAID` (เฉพาะ `slipMode=auto` และผ่านครบ)
6. แคชเชียร์ยืนยัน → `POST /api/orders/:id/transition {status: PAID}` → `SENT_TO_KITCHEN`

> ⚠️ OCR พิสูจน์ได้แค่ว่า "ภาพดูเหมือนสลิปที่ถูก" ไม่ใช่เงินเข้าจริง ระยะ 1 ใช้ `slipMode=review` เท่านั้น
> แคชเชียร์ต้องเช็กยอดเข้าในแอปธนาคารของร้านทุกใบ

### 5.2 ตั้งเครื่องที่ร้าน
- [ ] เครื่องแคชเชียร์ (เป็น branch server ด้วย): Docker + Node 22 · IP คงที่ใน LAN · ตั้งให้ server เปิดเองหลังรีบูต
- [ ] เครื่องแคชเชียร์: ปิดโหมด sleep และตั้งเวลา Windows Update นอกเวลาเปิดร้าน · ห้ามปิดเครื่องหรือรีสตาร์ทระหว่างเปิดร้าน เพราะตู้ ครัว และจอคิวต่อเครื่องนี้ทั้งหมด
- [ ] `.env`: `RF_BRANCH_CODE` · `RF_PROMPTPAY_ID` · เปลี่ยนรหัสผ่าน DB จาก `resflow_dev`
- [ ] migrate + seed แล้ว `curl http://<ip>:8080/api/health` ตอบปกติ
- [ ] `npm run fetch-tessdata` แล้วลองส่งสลิปตัวอย่างอ่านได้
- [ ] backup: `ops/backup.sh` ทุกชั่วโมง · `ops/backup.sh --verify` ทุกคืน · `ops/offsite.sh` · ซ้อมกู้ `ops/restore.sh` 1 ครั้ง

### 5.3 ค่าตั้งที่หน้าภาพรวม (Dashboard)
| key | ค่าระยะ 1 | หมายเหตุ |
|---|---|---|
| `serviceMode` | `PAY_FIRST` | `OPEN_TABLE` เป็นเฟสถัดไป |
| `payStaticQr` | เปิด | |
| `payCash` | เปิด | `cashMode` A = ไปจ่ายที่เคาน์เตอร์ · B = พิมพ์ใบชำระ |
| `payBeamQr` · `payBoltCard` | ปิด | ยังไม่มีบัญชี Beam |
| `slipMode` | `review` | ห้าม `auto` จนผ่าน [5.6](#56-ก่อนเปิด-slipmodeauto) |
| `qrTimeoutSec` | 60 (ปรับตามหน้างาน) | |
| `tableTagMode` | ตามร้าน | OFF / TABLE_NO / TAG_NO |

ฮาร์ดแวร์:
- [ ] จับคู่คีออสก์ แท็บเล็ตโต๊ะ และ KDS ด้วยรหัส 6 หลักจากหน้าภาพรวม
- [ ] Chrome คีออสก์: `--unsafely-treat-insecure-origin-as-secure=http://<ip>:8080` (ไม่งั้นกล้องและ service worker ใช้ไม่ได้) หรือใช้ HTTPS
- [ ] Chrome จอคิว: `--autoplay-policy=no-user-gesture-required`
- [ ] เครื่องพิมพ์: IP คงที่ พอร์ต 9100 พิมพ์ทดสอบได้
- [ ] แสงหน้ากล้องคีออสก์พอ อ่านสลิปบนมือถือได้ที่ระยะ 15–30 ซม.
- [ ] (เฟสถัดไป) โหมดเปิดโต๊ะ: Wi-Fi ลูกค้าเข้าถึง server ได้ และตั้ง `publicBaseUrl`

### 5.4 Test case ระยะ 1
ใช้เงินจริงจำนวนน้อย (1–5 บาท) โอนเข้าบัญชีร้าน
ตรวจผลจาก 3 ที่: **หน้าจอ** · **`audit_log`** (ใครเปลี่ยนสถานะ เมื่อไร เหตุผล) · **`GET /api/sync/status`** (outbox ค้าง)

| รหัส | สถานการณ์ | วิธีทดสอบ | ผลที่ต้องได้ |
|---|---|---|---|
| TC-S01 | สลิปถูกต้อง | สั่ง 1 จาน → QR ร้าน → โอนจริง → ยกสลิป | ผ่านทุกกฎ → `PAYMENT_REVIEW` → แคชเชียร์ยืนยัน → `SENT_TO_KITCHEN` สลิปครัวออก |
| TC-S02 | ยอดไม่ตรง | โอนขาด 1 บาท แล้วยกสลิป | กฎยอดไม่ผ่าน · เข้าคิวแคชเชียร์พร้อมเหตุผล · ไม่เข้าครัวเอง |
| TC-S03 | สลิปเก่า | ใช้สลิปที่โอนก่อนออก QR ใบนี้ | กฎเวลาไม่ผ่าน |
| TC-S04 | เลขอ้างอิงซ้ำ | ใช้สลิปเดียวกับ TC-S01 กับออเดอร์ใหม่ | กฎเลขอ้างอิงไม่ผ่าน |
| TC-S05 | โอนหลังหมดเวลา | รอเกิน `qrTimeoutSec` + 3 นาที แล้วโอนและยกสลิป | เวลาเป็นคำเตือน (WARN) แคชเชียร์ตัดสิน |
| TC-S06 | ภาพเบลอ | ยกสลิปไม่ชัด 3 ครั้ง | ให้ถ่ายใหม่ 2 ครั้ง ครั้งที่ 3 ส่งแคชเชียร์พร้อมภาพ |
| TC-S07 | QR หมดเวลา เงินเข้าแล้ว | โอนแต่ไม่ยกสลิป ปล่อยให้หมดเวลา | `PAYMENT_TIMEOUT` อยู่ในคิวตรวจ · แคชเชียร์ยืนยันได้ · ออเดอร์ไม่หาย |
| TC-S08 | เงินสด A และ B | เลือกเงินสด ทั้ง `cashMode` A และ B | `WAITING_CASH` → รับเงิน → เข้าครัว · B พิมพ์ใบชำระ |
| TC-S09 | POS หลายสถานี | แคชเชียร์คีย์สุกี้ + เครื่องดื่ม + ของหวาน | ตั๋วแยก KITCHEN / BAR / DESSERT ถูก |
| TC-S10 | ครัวพร้อมไม่พร้อมกัน | ครัวกดพร้อมก่อน บาร์ทีหลัง | `PREPARING` จนครบทุกสถานี แล้ว `READY` · จอคิวเรียกพร้อมเสียง |
| TC-S14 | ส่งซ้ำตอนสายหลุด | กดชำระแล้วถอดสาย LAN คีออสก์ 30 วิ แล้วเสียบกลับ | ออเดอร์เกิดครั้งเดียว (`clientUuid` เดิม) |
| TC-S15 | รีโหลดระหว่างสั่ง | รีเฟรชคีออสก์ตอนมีของในตะกร้า | กลับมาที่เดิม (ต้องตั้ง Chrome flag) |
| TC-S16 | ไม่มีอินเทอร์เน็ตทั้งสาขา | ถอดสาย WAN ของเราเตอร์ แล้วขาย 10 ออเดอร์ | ขายได้ปกติ · outbox ค้าง · ขึ้น HQ เองเมื่อเน็ตกลับ |
| TC-S17 | เครื่องพิมพ์ไม่มีกระดาษ | เอากระดาษออก แล้วสั่งอาหาร | KDS ยังเห็นตั๋ว · งานค้างใน `/api/print/queue` · เติมกระดาษแล้วกดลองใหม่ได้ |
| TC-S18 | ยกเลิก / void | ยกเลิกก่อนจ่าย และ void หลังจ่าย | ต้องใส่เหตุผล · รายการหายจากครัว · มีใน `audit_log` |
| TC-S19 | ปิดกะ | ปิดกะท้ายวันที่ `closing.html` | ยอดเงินสดและเงินโอนตรงกับออเดอร์ |

#### เฟสถัดไป · เปิดโต๊ะ (ไม่อยู่ใน MVP เฟส 1)
เก็บไว้ทดสอบเมื่อเริ่มเปิดโต๊ะ ไม่นับเป็นเงื่อนไขปิดระยะ 1

| รหัส | สถานการณ์ | วิธีทดสอบ | ผลที่ต้องได้ |
|---|---|---|---|
| TC-S11 | เปิดโต๊ะ หลายรอบหลายเครื่อง | เปิดโต๊ะ → ลูกค้าสั่งผ่านใบ QR → พนักงานสั่งเพิ่ม → แท็บเล็ตสั่งเพิ่ม | ทุกรอบเข้าครัวทันที · บิลเดียว · ยอดรวมถูก |
| TC-S12 | ปิดบิลเปิดโต๊ะด้วยสลิป | ขอเช็คบิล → แคชเชียร์สแกนใบ QR → QR ร้าน → สลิป | `PAID` → `COMPLETED` · โต๊ะว่าง · ไม่ส่งครัวซ้ำ |
| TC-S13 | ใบ QR หลังปิดบิล | สแกนใบ QR เดิมหลังปิดบิล | ใช้ไม่ได้ สั่งเพิ่มไม่ได้ |

SQL ช่วยตรวจ (รันใน `docker exec -it resflow-db psql -U resflow -d resflow`):
```sql
-- สถานะออเดอร์ล่าสุด
SELECT id, status, service_mode, total, updated_at FROM cf_order ORDER BY updated_at DESC LIMIT 10;
-- ประวัติของออเดอร์หนึ่งใบ (ใคร · เมื่อไร · เหตุผล)
SELECT ts, event_type, old_status, new_status, actor_kind, reason FROM audit_log WHERE order_id = '<id>' ORDER BY ts;
-- ผลตรวจสลิปของออเดอร์ (ยอด เวลา เลขอ้างอิงที่อ่านได้ + ผลกฎ)
SELECT parsed_amount, parsed_tx_at, parsed_ref, parsed_bank, verdict, checks, ocr_ms FROM payment_slip WHERE order_id = '<id>';
```

### 5.5 Field test สาขานำร่อง
1. วันแรกให้มีบิลกระดาษสำรองที่เคาน์เตอร์ (`ops/README.md`)
2. Dev อยู่หน้าร้านช่วงเย็น (คิวหนักที่สุด)
3. จดทุกปัญหาลงตารางใน [8](#8-บันทึกผลและรายงานบั๊ก) พร้อมเวลาและเลขออเดอร์
4. ท้ายวัน: ปิดกะ เทียบยอดกับเงินจริงและแอปธนาคาร · ตรวจ backup ของวันนั้น

### 5.6 ก่อนเปิด `slipMode=auto`
- [ ] เก็บสลิปจริงจากธนาคารหลัก ธนาคารละอย่างน้อย 30–50 ใบ (KBANK SCB BBL KTB TTB BAY ฯลฯ)
- [ ] เขียนสคริปต์วัดผล (ยังไม่มี) เช่น `api/tools/slip-bench.js` ที่รัน `slip-ocr.js` + `cf-slip-rules.js` กับโฟลเดอร์ภาพ แล้วรายงานต่อธนาคาร:
  อ่านยอดถูก % · อ่านเวลาถูก % · อ่านเลขอ้างอิงถูก % · ผ่านทั้งที่ไม่ควรผ่าน (false pass) จำนวนใบ
- [ ] ทดสอบสลิปแก้ยอด สลิปเก่า และสลิปซ้ำ ต้องไม่ผ่านโหมดอัตโนมัติ
- [ ] เจ้าของร้านรับทราบเป็นลายลักษณ์อักษรว่า OCR ไม่ได้พิสูจน์ว่าเงินเข้าจริง

### 5.7 ถือว่าระยะ 1 เสร็จเมื่อ
- ทุก test case ในตารางหลักของ 5.4 (ยกเว้นเปิดโต๊ะ) ผ่าน 2 รอบติดกัน
- integration test ของเส้นทางสลิป (ช่องว่างใน [4](#4-ชั้นของการทดสอบ)) เพิ่มแล้วและผ่าน
- สาขานำร่องใช้งานจริง 1 วันเต็มโดยไม่ต้องใช้บิลกระดาษ
- ยอดปิดกะตรงกับเงินจริง

---

## 6. ระยะ 2 · ทดสอบ Beam

รายละเอียดการเชื่อมอยู่ใน [docs/PAYMENTS-BEAM.md](PAYMENTS-BEAM.md)
โค้ดเสร็จแล้ว (P3): `api/src/payments/beam-client.js` (ที่เดียวที่เรียก Beam) · `poller.js` (ถามทุก 2.5 วิ) · `routes/charges.js`

### 6.1 ทดสอบกับตัวจำลอง (ทำได้เลย)
```bash
cd api && npm run fake-beam                  # หน้าควบคุม http://127.0.0.1:8199/
# ใน .env ของ branch server แล้วรีสตาร์ท
RF_BEAM_BASE_URL=http://127.0.0.1:8199
RF_BEAM_MERCHANT_ID=test-merchant
RF_BEAM_API_KEY=test-key
```
สั่งตัวจำลองด้วยหน้าควบคุม หรือ curl:
```bash
curl -X POST localhost:8199/__control/charges/<chargeId> -H 'content-type: application/json' -d '{"status":"SUCCEEDED"}'
curl -X POST localhost:8199/__control/charges/<chargeId> -H 'content-type: application/json' -d '{"status":"FAILED"}'
curl -X POST localhost:8199/__control/bolt-intents/<id> -H 'content-type: application/json' -d '{"result":"CH_SUCCEEDED"}'
curl -X POST localhost:8199/__control/down -H 'content-type: application/json' -d '{"down":true}'
curl localhost:8199/__control/state
```

| รหัส | สถานการณ์ | วิธีทดสอบ | ผลที่ต้องได้ |
|---|---|---|---|
| TC-B01 | Beam QR สำเร็จ | เปิด `payBeamQr` → จ่าย → สั่ง SUCCEEDED | `PAID` → `SENT_TO_KITCHEN` ครั้งเดียว · ไม่ต้องตรวจสลิป |
| TC-B02 | Beam QR ล้มเหลว | สั่ง FAILED | กลับไปเลือกวิธีอื่นได้ |
| TC-B03 | QR หมดเวลา | ไม่สั่งอะไรจนเกิน `qrTimeoutSec` | charge EXPIRED · `PAYMENT_TIMEOUT` |
| TC-B04 | เงินเข้าช้า | หมดเวลาแล้วค่อยสั่ง SUCCEEDED | `settlePaid()` เดินผ่าน `PAYMENT_REVIEW` · ไม่ทิ้งเงิน |
| TC-B05 | Beam ล่ม | `/__control/down` true | ปุ่ม Beam หาย · QR ร้านกลับมา (`staticQrOnlyWhenOffline`) · เปิดกลับแล้วใช้ได้อีก |
| TC-B06 | Bolt | จับคู่ Bolt → จ่ายบัตร → `CH_SUCCEEDED` / `CH_CARD_DECLINED` | สำเร็จปิดบิล · ปฏิเสธแล้วเลือกวิธีอื่นได้ |
| TC-B07 | คืนเงิน | คืนเงินบิลที่จ่ายผ่าน Beam · กดซ้ำ | `REFUNDED` · Beam ได้คำสั่งคืนครั้งเดียว |
| TC-B08 | poll ซ้ำ / webhook ซ้ำ | ปล่อย poller ทำงานหลังจ่ายแล้ว | ไม่บันทึกการจ่ายซ้ำ (`{already: true}`) |

### 6.2 Playground ของ Beam
- [ ] สมัคร Beam Lighthouse รับ merchant id และ API key ของ playground
- [ ] `.env`: `RF_BEAM_ENV=playground` · `RF_BEAM_MERCHANT_ID` · `RF_BEAM_API_KEY` · **ลบ** `RF_BEAM_BASE_URL`
- [ ] รัน TC-B01–B08 ซ้ำกับ playground (บัตรทดสอบ `4111 1111 1111 1111`)
- [ ] จับคู่เครื่อง Bolt จริงกับคีออสก์และ POS (`POST /api/devices/:id/bolt-pair` รหัส 6 หลัก)
- [ ] ถ้ามี HQ: ตั้ง webhook ไป `https://<HQ>/webhooks/beam` และ `RF_BEAM_WEBHOOK_KEY`

คำถามที่ต้องได้คำตอบจาก Beam ก่อนขึ้น production:
- `rawData` ของ QR เป็น EMV string หรือไม่
- Bolt intent ต้องระบุ `paymentMethod` แบบไหน
- Rate limit ของ API (poller ถามทุก 2.5 วิต่อ charge)
- เอกสาร KYC ที่ร้านต้องเตรียม · รอบเงินเข้าบัญชี (settlement)

### 6.3 Production
- [ ] KYC ผ่าน · ได้ key production · `RF_BEAM_ENV=production`
- [ ] จ่ายจริง 1 บาท แล้วคืนเงิน
- [ ] ยอด settlement เข้าบัญชีร้านตรงกับรายงาน
- [ ] เปิด `payBeamQr` ทีละสาขา · ตั้ง `staticQrOnlyWhenOffline=on` ให้ QR ร้าน + สลิปเป็นทางสำรอง

ถือว่าเสร็จเมื่อ: ตัวจำลองและ playground ผ่านครบ · จ่ายจริงและคืนเงินจริงสำเร็จ · สาขานำร่องใช้ Beam 1 สัปดาห์ไม่มีออเดอร์ค้าง

---

## 7. ระยะ 3 · ขึ้น HQ บนคลาวด์จริง

รายละเอียดอยู่ใน [docs/HQ.md](HQ.md)

```bash
cd hq && npm install
docker exec resflow-db psql -U resflow -d resflow -c "CREATE DATABASE resflow_hq"   # หรือ DB บนคลาวด์
npm run migrate
HQ_NEW_PASSWORD=... npm run create-user
npm start                                   # :8090 → /hq/
# ที่สาขา หลังได้รหัสจับคู่ 8 ตัวจากหน้า HQ (อายุ 15 นาที)
cd api && npm run hq:pair -- --url https://<HQ> --code XXXXXXXX
npm run hq:resync
```

- [ ] เลือกที่ host + โดเมน HTTPS
- [ ] รัน **instance เดียว** (คิว relay อยู่ในหน่วยความจำ)
- [ ] proxy timeout มากกว่า 35 วิ (long-poll 25 วิ · พารามิเตอร์ `timeout` ของ `/relay/v1/wait` เป็นวินาที)
- [ ] ตั้ง `HQ_PUBLIC_URL` และ `RF_BEAM_WEBHOOK_KEY`
- [ ] จับคู่ทุกสาขาแล้ว resync

| รหัส | สถานการณ์ | ผลที่ต้องได้ |
|---|---|---|
| TC-H01 | สาขาขายแล้วดูหน้า HQ | ยอดขึ้นภายในไม่กี่วินาที (push ทุก 3 วิ) |
| TC-H02 | แก้ราคากลางที่ HQ | สาขาได้ราคาใหม่ทันที (relay งาน CONFIG) หรือไม่เกิน 20 วิ |
| TC-H03 | ใบ QR ผ่านเน็ตมือถือ | เปิดเมนูผ่าน `/r/<code>/api/t/…` ได้ ตอบภายใน 1 วิ |
| TC-H04 | ปิด HQ 10 นาทีระหว่างขาย | สาขาขายต่อได้ · outbox ค้าง · HQ กลับมาแล้วยอดครบ ไม่ซ้ำ |
| TC-H05 | ปิดเน็ตสาขา | HQ แสดงสาขาออฟไลน์ · มือถือที่ผ่าน relay ลองใหม่ทุก 5 วิ |

ถือว่าเสร็จเมื่อ: ทุกสาขาออนไลน์ในหน้า HQ · เมนูและราคากลางลงถึงสาขา · ยอดของวันตรงกับสาขา

---

## 8. บันทึกผลและรายงานบั๊ก

### 8.1 บันทึกผลทดสอบ
เปิด issue ต่อรอบทดสอบ แล้วเติมตารางนี้

| วันที่ | รหัส | ผล (ผ่าน / ไม่ผ่าน) | เครื่อง / สาขา | เลขออเดอร์ | หมายเหตุ |
|---|---|---|---|---|---|
| | | | | | |

### 8.2 รายงานบั๊ก
```
หัวเรื่อง: [TC-Sxx] สรุปอาการสั้นๆ
สาขา / เครื่อง: MAIN / คีออสก์ 2
เลขออเดอร์: ...
ขั้นตอนที่ทำ: 1. ... 2. ...
ผลที่ได้: ...
ผลที่ต้องได้: ...
หลักฐาน: ภาพหน้าจอ · ภาพสลิป (ปิดเลขบัญชี) · แถวใน audit_log · log ของ server
```

---

## 9. ปัญหาที่เจอบ่อย

| อาการ | สาเหตุ / วิธีแก้ |
|---|---|
| คีออสก์ขึ้น "เครื่องนี้ใช้กล้องไม่ได้" | เปิดผ่าน `http://<ip>` → ใช้ HTTPS หรือ Chrome flag `--unsafely-treat-insecure-origin-as-secure` |
| `npm run test:int` ไม่ยอมรัน | มี server dev ชี้ฐาน `resflow` อยู่ → หยุดก่อน (เคยล้างเมนูในฐานพัฒนามาแล้ว) |
| test:int หาฐานไม่เจอ | ยังไม่ได้สร้าง `resflow_hq_test` / `resflow_b2` → ดู [2](#2-ตั้งเครื่องพัฒนา) |
| server ไม่ยอมเปิด | `RF_BRANCH_CODE` ไม่ตรงกับฐาน (1 ฐาน = 1 สาขา) |
| สลิปอ่านไม่ออกทุกใบ | ยังไม่ได้ `npm run fetch-tessdata` หรือแสงหน้ากล้องไม่พอ |
| คิวพิมพ์ขึ้น DONE แต่กระดาษไม่ออก | DONE แปลว่าส่งข้อมูลแล้วเท่านั้น → ตรวจเครื่องพิมพ์ · ลองกับ `test/fake-printer.js` |
| จอคิวไม่มีเสียง | ยังไม่ตั้ง `--autoplay-policy` หรือยังไม่มีไฟล์เสียงใน `app/audio/` |
| สาขาวน relay ถี่ผิดปกติ | ส่ง `timeout` เป็นมิลลิวินาทีแทนวินาที |
| แก้หน้าคีออสก์แล้ว artifact ไม่ตรง | ลืม `python tools/build_kiosk_artifact.py` |
| อาการอื่นหน้าร้าน | ดูตารางอาการใน `ops/README.md` |
