# ชำระเงินผ่าน Beam — สรุปและขั้นตอนเปิดใช้

ResFlow ใช้ [Beam Checkout](https://beamcheckout.com) เป็นช่องทางหลักของ QR พร้อมเพย์ที่ยืนยันการจ่ายเอง
และใช้ **Beam Bolt** แทนเครื่อง EDC ของธนาคาร · QR พร้อมเพย์ของร้าน (ตรวจสลิป) และเงินสดเป็นทางสำรอง

> ข้อมูลในหน้านี้สรุปจากเอกสารทางการ [docs.beamcheckout.com](https://docs.beamcheckout.com/) (อ่านเมื่อ 30 พ.ย. 2569)
> ราคาและเงื่อนไขอาจเปลี่ยน — ยืนยันกับ Beam ก่อนเซ็นสัญญา

## Beam ทำอะไรให้ร้าน

| เรื่อง | รายละเอียด |
|---|---|
| QR พร้อมเพย์ | สร้าง QR ตามยอดผ่าน API · Beam บอกเองว่าจ่ายแล้ว ไม่ต้องตรวจสลิป · ค่าธรรมเนียมหน้าราคา "เริ่มต้นฟรี" |
| บัตร / e-wallet | บัตรทั่วไป 1.80% · บัตรพรีเมียมหน้าร้าน 2.75% · ต่างประเทศ 3.25% · e-wallet 2.95% ([ราคา](https://beamcheckout.com/pricing)) |
| Beam Bolt | แท็บเล็ต Android มี NFC (Bolt+ หรือเครื่องของร้าน) · ระบบสั่งยอดไปที่เครื่อง ลูกค้าแตะบัตร/สแกน QR · **ต้องมีเน็ต ไม่มีโหมดออฟไลน์** |
| คืนเงิน | ผ่าน API · พร้อมเพย์คืนได้เต็มจำนวนเท่านั้น · ค่าธรรมเนียมไม่คืน (ตาม [FAQ ของ Qashier](https://support.qashier.com/en/articles/9900685-th-beam-qr-faq)) |

## ResFlow ต่อกับ Beam อย่างไร

```
คีออสก์ / POS / หน้าโต๊ะ / มือถือลูกค้า
        │ POST /api/orders/:id/charges  (QR หรือ TERMINAL)
        ▼
เครื่องแม่ข่ายสาขา ──HTTPS ออกอย่างเดียว──▶ Beam API
   payment_charge (PENDING)                 POST /api/v1/charges · POST /api/v1/bolt-intents
   poller ถามทุก 2.5 วินาที ◀──────────────  GET  สถานะ
        │ สำเร็จ
        ▼
   settlePaid() → จ่ายก่อน: เข้าครัว · เปิดโต๊ะ: ปิดบิล ปิดใบ QR
```

- **สาขาเป็นฝ่ายถาม Beam เอง ไม่รอ webhook** เพราะเครื่องแม่ข่ายอยู่หลังเน็ตของห้าง รับการเชื่อมต่อจากข้างนอกไม่ได้
  · ฟังก์ชันตรวจลายเซ็น webhook (`verifyWebhook`) เตรียมไว้แล้ว ใช้เมื่อมีคลาวด์ (P6) รับแทน
- ทุกคำขอแบบเขียนส่ง `x-beam-idempotency-key` ผูกกับรายการเก็บเงิน — เน็ตสะดุดแล้วส่งซ้ำไม่เก็บเงินสองรอบ
- Beam ใช้ไม่ได้ (เน็ตหลุด/Beam ล่ม) → ปุ่ม Beam หายเอง และ QR ของร้านกลับมาแทน (`staticQrOnlyWhenOffline`)
- QR ที่ลูกค้าจ่ายช้าหลังหมดเวลา: บิลไป "รอตรวจสอบ" ให้แคชเชียร์ดู — เงินที่เข้าแล้วไม่ถูกทิ้ง

## ขั้นตอนเปิดใช้จริง

1. **สมัคร Beam** แล้วขอคีย์ playground (merchant ID + API key) จาก [Lighthouse](https://lighthouse.beamcheckout.com)
2. ใส่ใน `.env` ของเครื่องแม่ข่าย (ห้าม commit · ห้ามส่งในแชต):
   ```
   RF_BEAM_ENV=playground
   RF_BEAM_MERCHANT_ID=...
   RF_BEAM_API_KEY=...
   ```
3. เปิดในหน้าตั้งค่าคีออสก์: "QR พร้อมเพย์ผ่าน Beam" และ/หรือ "บัตร/e-wallet ที่เครื่อง Beam Bolt"
4. **ผูกเครื่อง Bolt:** เปิดแอป Beam Bolt เข้าโหมด Pairing → เครื่องแสดงรหัส 6 หลัก
   → หน้าภาพรวม › อุปกรณ์ › เลือกคีออสก์/เคาน์เตอร์ › "ผูกเครื่อง Beam Bolt" แล้วกรอกรหัส
5. ทดสอบใน playground: จ่าย QR แล้วกด "Mark as Succeeded" ที่หน้า Force Charge ของ Beam · บัตรทดสอบ `4111111111111111`
6. **ขึ้นจริง:** สร้างคีย์ production ใน Lighthouse → เปลี่ยน `RF_BEAM_ENV=production` และคีย์
   → จ่ายจริง 1 บาทแล้วสั่งคืนจากหน้าออเดอร์ (ตรวจว่าเงินเข้าและคืนจริง)

## พัฒนาโดยไม่มีบัญชี Beam

```bash
cd api && npm run fake-beam        # ตัวจำลองที่ http://127.0.0.1:8199 (หน้าแรกมีปุ่มบังคับจ่ายสำเร็จ/ล้ม/Beam ล่ม)
# .env ของเครื่องพัฒนา
RF_BEAM_BASE_URL=http://127.0.0.1:8199
RF_BEAM_MERCHANT_ID=test-merchant
RF_BEAM_API_KEY=test-key
```
ตัวจำลองตอบรูปทรงตามเอกสาร Beam แต่**ห้ามถือว่าผ่านกับ Beam จริงแล้ว** จนกว่าจะทดสอบกับ playground

## ยังต้องยืนยันกับ Beam (เอกสารไม่ได้บอก)
- `encodedImage.rawData` เป็นสตริง EMV ของ QR จริงหรือไม่ (ถ้าใช่ วาด QR เองได้คมกว่ารูป)
- Bolt intent ต้องระบุวิธีจ่ายไหม — ตอนนี้ส่ง `CARD` · ลูกค้าเลือกบัตร/QR บนเครื่องเองได้ไหม
- ขีดจำกัดจำนวนการเรียก API · ยอดต่ำสุด/สูงสุด · รอบโอนเงินเข้าร้าน · เอกสาร KYC

## อ้างอิง
- เอกสาร: [หน้าแรก](https://docs.beamcheckout.com/) · [Charges API](https://docs.beamcheckout.com/charges/charges-api)
  · [Bolt Intents](https://docs.beamcheckout.com/bolt-intents/bolt-intent-api) · [Bolt Pairing](https://docs.beamcheckout.com/beam-bolt/pairing-mode)
  · [Refunds](https://docs.beamcheckout.com/refunds/refunds-api) · [Webhook](https://docs.beamcheckout.com/webhook-authentication)
  · [Idempotency](https://docs.beamcheckout.com/get-started/idempotency-request) · [Test data](https://docs.beamcheckout.com/test-data)
  · [Go-live](https://docs.beamcheckout.com/go-live-checklist)
- ราคา: [beamcheckout.com/pricing](https://beamcheckout.com/pricing)
