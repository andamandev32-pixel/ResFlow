# ResFlow — กติกาของ project

ResFlow คือแพลตฟอร์มร้านอาหารหลายสาขา แยกมาจาก cafeflow ร้านแรกที่ใช้คือ **สุกี้ช้างเผือก** (ร้านสุกี้ในห้าง)
สะกดชื่อ **ResFlow** ทุกที่ที่คนเห็น ส่วนชื่อทางเทคนิคใช้ตัวเล็ก `resflow`

- แผนหลักคือ `docs/PLAN.md` ทำทีละเฟส P0→P7 และอัปเดตตารางสถานะใน `README.md` เมื่อจบเฟส
- เอกสารเดิมของ cafeflow อยู่ที่ `docs/reference/` ใช้อ้างอิงเท่านั้น ไม่ใช่สเปกของ ResFlow
- สถาปัตยกรรม: สาขามีเครื่องแม่ข่าย (api + PostgreSQL) ทำงานบน LAN ได้แม้ไม่มีเน็ต + คลาวด์ HQ
  - **ทุกข้อมูลมีเจ้าของเดียว**: สาขาเป็นเจ้าของการขาย (ส่งขึ้นอย่างเดียว) HQ เป็นเจ้าของเมนูกลาง โปร แต้ม ค่าตั้งกลาง (ส่งลงอย่างเดียว)
  - สาขาเป็นฝ่ายเชื่อมต่อออกไปหา HQ เสมอ ห้ามออกแบบให้ HQ ยิงเข้าสาขา
- รูปแบบบริการตั้งต่อสาขา: `PAY_FIRST` (จ่ายก่อนเข้าครัว) และ `OPEN_TABLE` (เปิดโต๊ะ สั่งหลายรอบ จ่ายตอนปิด)

## โค้ด
- api: Node 22 CommonJS, Fastify 5, raw SQL ผ่าน `api/src/db/pool.js` ห้ามใส่ `"type": "module"` และห้ามเพิ่ม ORM/bundler
- ไฟล์ `cf-*` ยกมาจาก cafeflow ให้คงชื่อเดิม ของใหม่ใช้ prefix `rf-`
  ถ้าแก้บั๊กในไฟล์ `cf-*` ให้แจ้งผู้ใช้ว่าควรแก้ที่ cafeflow (และ smartcheckout ถ้ามีไฟล์เดียวกัน) ด้วย
- `shared/` เป็นตรรกะบริสุทธิ์ (UMD) ใช้ทั้งเบราว์เซอร์ เซิร์ฟเวอร์ และอาร์ติแฟกต์คีออสก์ — ห้ามอ้าง window/document/fetch/localStorage/process
- สถานีผลิตและหมวดเครื่องดื่มประกาศที่เดียวใน `shared/cf-consts.js` (`CF_STATIONS`, `CF_DRINK_CATEGORIES`, `CF_CATEGORY_STATION`)
  ห้าม hard-code รหัสหมวดหรือสถานีในหน้าเว็บ/route อีก · เพิ่มสถานีต้องแก้ CHECK ในฐานด้วย migration ใหม่
- migration ที่รันแล้วห้ามแก้แม้แต่คอมเมนต์ (`migrate.js` เทียบ checksum) — สร้างไฟล์ใหม่ และไม่ต้องใส่ BEGIN/COMMIT

## หลายสาขา (P1 · migration 004)
- **ฐานหนึ่งก้อน = สาขาเดียว** (`rf_node`) เซิร์ฟเวอร์ที่ `RF_BRANCH_CODE` ไม่ตรงกับฐานจะสตาร์ทไม่ขึ้น — ตั้งใจ
- **outbox เขียนโดย trigger `rf_outbox` ในฐาน** ห้ามเขียน outbox เองในโค้ด · `touch()` เขียนแค่ change_log ให้ SSE
  - ตารางใหม่ที่ต้องซิงก์ขึ้น HQ: เพิ่มเข้า specs ใน migration ใหม่ (กุญแจ · คอลัมน์ลับ · คอลัมน์ heartbeat)
  - คอลัมน์ลับ (รหัสผ่าน token) ต้องอยู่ในรายการตัดออกเสมอ — มีเทสต์ตรวจใน `test/int`
  - `row_rev` / `updated_at` trigger ตั้งให้ ไม่ต้องใส่ใน UPDATE
- id ที่คนอ่านมีรหัสสาขา: ออเดอร์ `O-<สาขา>-<ปปดดวว>-A001` · รอบขาย `SH-<สาขา>-…` · สินค้าที่สาขาสร้าง `P-<สาขา>-…`
- เมนูที่ `source = 'HQ'` สาขาแก้ไม่ได้ (`assertBranchOwned` ใน `routes/admin.js`) ยกเว้นสถานะหมด
  (`PATCH /api/products/:id/availability`) · route ใหม่ที่แก้เมนูต้องเรียก `assertBranchOwned` ด้วย
- **ลูกค้าสั่งผ่านใบ QR** (`qrOrderMode`): `CONFIRM` = รอบเป็น `PENDING` (ไม่บวกยอด/ไม่ตัดสต็อก/ไม่เข้าครัว) จนกด `acceptRound` · ที่คืนสต็อกต้องข้ามรอบ PENDING (`restockOrder`) · HQ คุมสินค้าแค่ เปิดขาย/ปิดขาย (`PATCH /api/hq/products/:id/sale`) ส่วน "หมด" ของสาขา
- **เมนูมาจาก HQ ทางเดียว** (`menuFromHqOnly` ค่าเริ่มต้นเปิด · ปิดได้ที่ HQ เท่านั้น): สาขาดูเมนู/ราคาได้อย่างเดียวแม้ยังไม่จับคู่ · สาขาจริงใหม่ใช้ `npm run seed -- --no-menu` · route ใหม่ที่แก้เมนูต้องเรียก `assertMenuEditable` ด้วย
- ช่วงเวลาขาย (`avail_from`/`avail_to` · เวลาไทย) **บังคับจริง**: `CFRulesCore.inSaleWindow` / `offHours` ใน `priceCart` และหน้าจอลูกค้า
- สต็อก (`stock_qty`) เป็นของสาขา ไม่ซิงก์ลงจาก HQ · เมนูจาก HQ ก็ยังตั้งได้ที่ `PATCH /api/products/:id/availability` (`stockQty`)
- **ค่าตั้ง**: ประกาศคีย์ใน `shared/rf-settings.js` ก่อนเสมอ (ค่าเริ่มต้น · ตรวจ · ชั้นที่ตั้งได้)
  - อ่านผ่าน `settingsOf()` / `effectiveSettings()` เท่านั้น ห้าม SELECT app_setting ตรง (จะข้ามล็อกของ HQ)
  - หน้าเว็บส่งเฉพาะคีย์ที่ผู้ใช้เปลี่ยน — ส่งทั้งฟอร์มจะตรึงค่าไว้ที่ชั้นสาขาโดยไม่ตั้งใจ
  - ส่ง `null` = ล้างค่าที่ตั้งทับ กลับไปใช้ชั้นบน

## รูปแบบบริการ (P2 · migration 005)
- บิลมี `service_mode`: `PAY_FIRST` (จ่ายก่อนแล้วเข้าครัว) / `OPEN_TABLE` (เปิดโต๊ะ สั่งหลายรอบ จ่ายตอนปิด)
  - ผังสถานะ: `CFFlow.canGo(status, to, serviceMode)` — **ต้องส่งโหมดเสมอ** ไม่งั้นได้ผังจ่ายก่อน
- **ครัวรู้จักแค่ "รอบ"**: สถานะครัวคือ `order_station_status (order_id, round_no, station)`
  - บิลจ่ายก่อน = รอบเดียว (1) · ของเข้าครัวผ่าน `sendToKitchen(c, br, order, ctx, roundNo)` ตัวเดียว
  - บิลเปิดโต๊ะ: สถานะบิลไม่เปลี่ยนตามครัว (OPEN_TAB → BILL_REQUESTED → รอชำระ → PAID → COMPLETED เอง)
- ทุกช่องทางคิดราคาผ่าน `priceCart()` ใน `routes/orders.js` · สั่งเพิ่มผ่าน `addRound()` ใน `routes/tables.js`
- ส่งซ้ำต้องได้ผลเดิม: บิลใช้ `clientUuid` + `submitAs` (สร้างพร้อมส่งไปรอชำระในคำขอเดียว) · รอบใช้ `clientUuid` ต่อบิล
- **ย้ายโต๊ะ / ส่วนลดท้ายบิล** (`routes/rf-bill.js`): ย้าย = ย้าย `table_session` (ใบ QR เดิมใช้ต่อ) · ส่วนลดเก็บเป็นบาทใน `cf_order.discount`
  และ `total = subtotal − discount` เสมอ (สั่งเพิ่มบวกทั้งสองช่อง) · แคชเชียร์ไม่เกิน `cashierDiscountLimit` · ให้ไม่ได้ระหว่างรอโอน/ตรวจสลิป
- **ใบ QR ประจำการเข้าร้าน** (migration 006): หนึ่งใบ = การเข้าร้านหนึ่งครั้ง = บิลหนึ่งใบ — ไม่ใช่ QR ประจำโต๊ะ
  · token อยู่ที่ `table_session.qr_token` ใช้ได้จนปิดบิล (`visitByToken` ค้นเฉพาะ session ที่ยังไม่ CLOSED)
  · พิมพ์ใบเองตอนเปิดโต๊ะ (`autoPrintVisitQr`, งานพิมพ์ `VISIT_QR`, `raster.visitSlip`) · พิมพ์ซ้ำได้ token เดิม
  · ลูกค้าสแกน (`/api/t/:token`): ดูบิล/เรียกเก็บเงินได้เสมอ · สั่งเพิ่มขึ้นกับ `allowTableQr`
  · แคชเชียร์สแกน (`GET /api/visits/:token` รับทั้ง token และ URL เต็ม) → หน้าโต๊ะเปิดที่รับเงิน
  · ลิงก์ใน QR ใช้ `publicBaseUrl` ถ้าตั้ง — มือถือลูกค้าต้องเข้าถึงเครื่องแม่ข่ายได้ (Wi-Fi ลูกค้า / คลาวด์ใน P6)
  · จำกัดอัตราในหน่วยความจำ · `qr_token` อยู่ในคอลัมน์ลับของ outbox และไม่ส่งใน bootstrap
- **รับออเดอร์โดยยังไม่มีโต๊ะ** (`walkInOrder` ค่าเริ่มปิด · migration 018 · `routes/rf-walkin.js`): บิล `OPEN_TABLE` ที่ `table_session_id` ว่าง
  · พนักงานมือถือจดรายการก่อนลูกค้าได้โต๊ะ / กลับบ้าน ใส่ชื่อ (`customer_name`) หรือป้ายหรือไม่ก็ได้ · สั่งเป็นรอบเข้าครัวทันทีด้วย `addRound()` ตัวเดิม
  · ผูกโต๊ะทีหลัง = `POST /api/orders/:id/assign-table` สร้าง `table_session` ให้บิลเดิม (ใบ QR ออกตอนนี้) · แก้ชื่อ/ป้าย = `PATCH /api/orders/:id/tab-info`
  · ครัว/สลิป/KDS ไม่มีโต๊ะให้โชว์ → ใช้ชื่อลูกค้า + เลขบิลเป็นคิว · รายการ "บิลที่ยังไม่มีโต๊ะ" อยู่หน้า `tables.html` · ยังไม่ขึ้นจอแสดงคิวลูกค้า (สถานะบิลไม่เปลี่ยนตามครัว)
- **หน้ารับออเดอร์ของพนักงานมือถือ** `waiter.html` (`app/js/page-waiter.js`): แยกจากผังโต๊ะ/แคชเชียร์ (เมนูนี้โชว์เฉพาะ WAITER — แคชเชียร์/ผู้จัดการใช้ปุ่มในหน้าโต๊ะ · ADMIN/MANAGER เปิดตรงด้วย URL ได้) · หน้า "สั่งเพิ่ม" เป็นเต็มจอหน้าตาเดียวกับหน้าลูกค้า `table.html` (overlay `#wTp` + `body.rf-tp` + `allTab`) — เปิดบิลไม่มีโต๊ะ · สั่งเพิ่ม · ใส่โต๊ะ · แก้ชื่อ ใช้ route ของ `rf-walkin.js` / `addRound()` ชุดเดิม มีผังโต๊ะหน้าตาเดียวกับของแคชเชียร์ (เปิดโต๊ะ `POST /api/tables/:id/open` ใช้ `ORDER_TAKE`) · ไม่มีรับเงิน/ส่วนลด/ย้ายโต๊ะ · มี "เรียกเก็บเงิน" (OPEN_TAB→BILL_REQUESTED) แจ้งแคชเชียร์ และ "กลับไปสั่งเพิ่ม" — `canTransition` ให้ `ORDER_TAKE` ทำได้เฉพาะสองสถานะนี้ · ปุ่มสั่งเพิ่ม/ใส่โต๊ะ/ชื่อ/เรียกเก็บเงินติดขอบล่างจอ· บทบาท `WAITER` (migration 019) สิทธิ์เท่าแคชเชียร์ที่โต๊ะ: `ORDER_TAKE` + `ORDER_VOID` + `PAY_RECEIVE` + `PAY_OVERRIDE: 'LIMITED'` (ไม่มีรายงาน/ปิดรอบ/ตั้งค่า/คืนเงิน) · ยกเลิกทั้งบิลได้เมื่อครัวยังไม่เริ่มทำ (`transition` ตรวจ) · กด "เรียกเก็บเงิน" แล้วไป `tables.html?pay=<orderId>` เปิดหน้ารับเงินเลย (`TablesPage.payNow`) · เข้าได้เฉพาะ `waiter.html` กับ `tables.html` (`CFAuth.guard`) · route ใหม่ที่เป็นงานรับออเดอร์ใช้ `ORDER_TAKE` ไม่ใช่ `PAY_RECEIVE` · หลายเครื่องพร้อมกันได้เพราะ `addRound` ล็อกแถวบิล `FOR UPDATE` · ใช้ผ่าน Wi-Fi ร้านเท่านั้น (relay ของ HQ ให้เฉพาะเส้นทางใบ QR ของลูกค้า)
- **ยกเลิกรายการเดียว** (`voidItem` ใน `routes/rf-bill.js` · `POST /api/orders/:id/items/:itemId/void`): เฉพาะบิลเปิดโต๊ะที่ OPEN_TAB/BILL_REQUESTED · ต้องมีเหตุผล · สิทธิ์ `ORDER_VOID` (เสิร์ฟยกเลิกได้เฉพาะรายการที่ครัวยังรอทำ QUEUED · ปุ่มอยู่ใน `waiter.html` ด้วย) · ครัวทำเสร็จแล้ว (READY) ผู้จัดการ/แอดมินเท่านั้น · คืนสต็อก ลดยอดรอบ/บิล ยกเลิก QR เก่า รอบที่ว่างเป็น REJECTED · `ready` ของสถานีห้ามแตะรายการ VOID
- **วิธีสแกนสลิปของพนักงาน** (`slipScanMode` · ตั้งค่า › การรับเงิน): `AUTO` ถ่ายให้เองเมื่อเห็น QR สลิป / `MANUAL` มีปุ่ม "ถ่ายสลิป" กดเอง · มีผลกับ `RFSlipScan` (แคชเชียร์/POS/โต๊ะ) เท่านั้น — คีออสก์ลูกค้า (`cf-kiosk-core.js`) ยังถ่ายเองเสมอ
- **รับเงินที่หน้าโต๊ะ**: แท็บ เงินสด / โอน-สแกนสลิป (`setPayTab`) · แท็บโอนเปิดกล้องทันที (`RFSlipScan autoStart` โหลด jsQR คู่ขนาน · ปรับโฟกัส/แสง) · สลิปไม่ผ่าน ≥2 ครั้งขึ้นปุ่ม "ยืนยันรับโอนแทนระบบ" (เหตุผล + เพดาน override) · จ่ายเสร็จค้างหน้า "ชำระแล้ว" มีปุ่มพิมพ์ใบเสร็จซ้ำ
- หน้าจอ P2: `tables.html` (โต๊ะ · ใช้บนมือถือพนักงานได้) · `pos.html` (แคชเชียร์คีย์บิลจ่ายก่อน)
  · `table.html` (ลูกค้า: `?t=<token>` จาก QR หรือแท็บเล็ตที่จับคู่เป็น TABLE) · ทั้งสามใช้ `app/js/rf-order-panel.js` ตัวเดียว
  · แผงสั่งอาหารเรียงตัวเลือกตามลำดับกลุ่มเหมือนเซิร์ฟเวอร์ — แก้ฝั่งหนึ่งต้องแก้อีกฝั่ง
- ตั๋วครัวบน KDS = บิล × รอบ (`CFKpi.queueFor`) · ปุ่มพร้อมเสิร์ฟส่ง `roundNo` เสมอ
- env ใช้ prefix `RF_` · DB `resflow` พอร์ต 5435 (กันชนกับ cafeflow 5433 และ smartcheckout 5434)
- ราคาเป็น sparse map: คีย์ที่ไม่มี = ไม่ขายแบบนั้น ไม่ใช่ราคา 0
- กติกาหน้าเว็บที่ยกมาจาก cafeflow อยู่ใน `app/README.md` — ที่พลาดบ่อย:
  - `design-system-2/` ห้ามแก้แม้แต่ไบต์เดียว
  - `cf-kiosk.css` ห้ามมี `@media (max-width:…)`
  - `cf-kiosk-core.js` / `cf-kiosk-art.js` ห้ามใช้ localStorage, fetch, ลิงก์ `.html` (อาร์ติแฟกต์ตรวจไว้)
  - แก้ไฟล์คีออสก์แล้วต้อง `python tools/build_kiosk_artifact.py`

## ชำระเงิน (P3 · migration 007) — docs/PAYMENTS-BEAM.md
- Beam (QR พร้อมเพย์ยืนยันเอง + Beam Bolt แทน EDC) ผ่าน `api/src/payments/` · HTTP ของ Beam อยู่ใน `beam-client.js` ที่เดียว
- **การจ่ายสำเร็จผ่าน `settlePaid()` ใน `routes/orders.js` ทางเดียว** — เรียกซ้ำได้ (บิลจ่ายแล้วคืน already)
- **สาขาถามสถานะเอง** (`payments/poller.js`) ไม่รอ webhook · webhook ใช้ผ่านคลาวด์ใน P6 (`verifyWebhook` พร้อมแล้ว)
- เรียก Beam **นอกทรานแซกชัน** ตอนเริ่มเก็บเงิน (บันทึก charge → เรียก Beam → เก็บ ref) · ทุก POST/PATCH มี idempotency key
- จำนวนเงินของ Beam เป็นสตางค์ — แปลงที่ `toSatang` / `fromSatang` เท่านั้น
- คีย์ Beam อยู่ใน `.env` เท่านั้น ห้ามลงฐาน outbox log · `bolt_connection_id` และ `idempotency_key` เป็นคอลัมน์ลับของ outbox
- คืนเงิน: เปลี่ยนสถานะก่อน แล้วสั่งคืนที่ Beam ในทรานแซกชันเดียวกัน (Beam ล้ม = ย้อนทั้งก้อน)
- ไม่มีบัญชี Beam ใช้ `npm run fake-beam` · ตัวจำลองผ่าน ≠ ผ่าน Beam จริง

## คีออสก์เน็ตหลุด (P4)
- `cf-kiosk-core.js` ไม่แตะ storage (ไปกับอาร์ติแฟกต์) — ส่งภาพสถานะออกทาง `opts.onState` รับคืนทาง `opts.resume`
  ตัวเก็บคือ `app/js/rf-kiosk-cache.js` (localStorage: เมนูล่าสุด · หน้าที่ลูกค้าอยู่ · รหัสเครื่องที่จับคู่)
- snapshot ที่เก็บในเครื่องตัด orders / payments / users / auditLogs / shifts / diningTables ทิ้งเสมอ
- เปิดหน้าตอนต่อเซิร์ฟเวอร์ไม่ติด: `CFStore.offlineFallback` → `CFStore.bootedOffline = true` แล้ว sync ตามปกติเมื่อเน็ตกลับ
- กดชำระตอนออฟไลน์: เก็บออเดอร์ไว้ (`state.pending`) ส่งซ้ำทุก 3 วิด้วย **clientUuid เดิม** จนติดหรือครบ `kioskOfflineWaitSec`
  แล้วไปต่อตามวิธีจ่ายที่เลือก · ห้ามสร้าง clientUuid ใหม่ระหว่างส่งซ้ำ (เซิร์ฟเวอร์คืนบิลเดิมได้เพราะ uuid เดิม)
- `app/sw.js` เน็ตก่อน-แคชทีหลัง ห้ามแคช `/api/` · เปลี่ยนรายการไฟล์ของคีออสก์ต้องแก้ `SHELL` ใน sw.js ด้วย
- `crypto.randomUUID` ไม่มีบนหน้า http:// — `cf-api.js` เติมให้แล้ว · ในคีออสก์ใช้ `CFKiosk.uuid()`

## สองภาษาและเสียง (P5 · migration 008)
- พจนานุกรม `shared/rf-i18n.js` — **กุญแจคือข้อความไทยในโค้ด** ไม่มีคำแปลก็แสดงไทย
  - ข้อความใหม่บนจอลูกค้าต้องผ่าน `this.t('…')` (คีออสก์/หน้าโต๊ะ) หรือ `T('…')` (rf-order-panel) เป็นตัวอักษรตรง ๆ แล้วเพิ่มคำแปลใน `EN`
  - คำที่มีจำนวนใช้ `{ one, other }` · `api/test/rf-i18n.test.js` ล้มถ้าขาดคำแปลหรือตัวแปร `{…}` ไม่ตรงกัน
- ชื่อสินค้า/หมวด/กลุ่มตัวเลือก/ตัวเลือกใช้ `name_en` (ว่างได้) · **สลิปครัวและใบเสร็จเป็นไทยเสมอ**
- หน้าหลังบ้าน (POS/โต๊ะ/แคชเชียร์) เป็นไทยอย่างเดียว — แผงสั่งอาหารเป็นอังกฤษเฉพาะเมื่อส่ง `lang`
- เสียง: บทพูดและชื่อไฟล์อยู่ใน `shared/rf-voice-cues.js` ที่เดียว → `node tools/gen-voice-script.js` สร้าง `docs/VOICE_SCRIPT.md`
  - ตัวเล่น `app/js/rf-voice.js`: ไฟล์ `app/audio/<th|en>/<id>.mp3` → เสียงสังเคราะห์ของเครื่อง → กริ่ง (เฉพาะ cue ที่ `chime`)
  - `/api/voice/files` บอกว่ามีไฟล์ไหน (ไม่ลองโหลดไฟล์ที่ไม่มี) · คีออสก์เล่นตอนเข้าหน้าผ่าน `cueFor()` ไม่เล่นตอนวาดซ้ำ

## คลาวด์ HQ (P6) — docs/HQ.md
- `hq/` เป็นบริการแยก (ฐาน `resflow_hq`) · สาขาเชื่อมออกเสมอ: ส่ง outbox (`api/src/sync/worker.js`) · ดึงเมนู/ค่าตั้งกลาง
  (`apply-config.js`) · long-poll รับงาน relay (`sync/relay.js`)
- token ประจำสาขาอยู่ใน `rf_node.hq_token` เท่านั้น — ห้าม log ห้ามส่งให้หน้าเว็บ (`/api/sync/status` ไม่มี token)
- **ทุกตารางที่ซิงก์ต้องติด trigger rf_outbox** — resync อ่านรายการตารางและคอลัมน์ลับจาก trigger เอง
- ของ HQ (`source='HQ'` / `layer='HQ'`) สาขาแก้ไม่ได้ยกเว้น `sold_out` · apply-config ไม่แตะ `sold_out`
- รายงาน HQ นับ "ขายแล้ว" ด้วยรายการสถานะเดียวกับ `api/src/routes/reports.js` — แก้ที่หนึ่งต้องแก้อีกที่
- relay: มือถือผ่าน HQ ได้เฉพาะเส้นทางใน `shared/rf-relay-paths.js` (สองฝั่งตรวจ) · Beam webhook เป็นแค่สัญญาณ
  ให้สาขา `pollCharge` เอง ห้ามเชื่อ payload · คิว HTTP อยู่ในหน่วยความจำ → HQ เครื่องเดียว
- พารามิเตอร์ `timeout` ของ `/relay/v1/wait` เป็น **วินาที** (เคยพลาดเป็นมิลลิวินาที → สาขาวนถี่ไม่หยุด)

## สีและแบรนด์
- **หน้าที่ลูกค้าเห็น** (kiosk, จอคิว, เมนูโต๊ะ) และหน้าเข้าสู่ระบบ ใช้สีร้านจาก `app/css/rf-brand.css` ไฟล์เดียว
  สุกี้ช้างเผือกเป็นโทนขาวแดง แดงหลัก `#D7210B` ดูดจากโลโก้ `app/img/brand/logo.png`
- **หน้า back-office** ก็ใช้ธีมแดงขาวเหมือนกัน (โหลด `rf-brand.css` ต่อจาก `ds-cafeflow-theme.css` ทุกหน้า) — ผู้ใช้สั่งเมื่อ 3 ธ.ค. 69; หน้าใหม่ต้องโหลดไฟล์นี้ด้วย
- สีสถานะต้องคงความหมาย: สำเร็จ = เขียว (`--status-success*`) แม้แบรนด์จะเป็นแดง ห้ามใช้ `--primary` กับสถานะ "สำเร็จ/พร้อม"
- ฟอนต์ Anuphan · ไม่มีเงา · ไอคอน Lucide ห้าม emoji · ข้อความภาษาไทยสั้นตรง (ภาษาที่สองคืออังกฤษ)

## ตรวจก่อน commit
```bash
cd api && npm test && npm run test:int      # test:int ต้องเปิด docker compose up -d db + migrate + seed
# ⚠️ หยุดเซิร์ฟเวอร์สาขาที่ชี้ฐานพัฒนาก่อน — เทสต์ HQ จับคู่ฐานกับ HQ ทดสอบชั่วคราว (เทสต์ตรวจและหยุดเองถ้าเจอ)
# ต้องมีฐาน resflow_hq_test และ resflow_b2 (migrate + seed ด้วย RF_BRANCH_CODE=SIAM) — ดู docs/HQ.md
python tools/build_kiosk_artifact.py --check
diff -r design-system/design-system design-system-2      # ต้องเงียบ
```
ถ้าแตะ migration หรือ route: `docker compose up -d db` → `npm run migrate && npm run seed` → ลองสร้างออเดอร์จริงหนึ่งใบ
