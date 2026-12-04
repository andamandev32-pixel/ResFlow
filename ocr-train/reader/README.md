# reader — ชุดโค้ด "อ่านสลิป" ของ ResFlow (ก๊อปมาเก็บ เอาไปใช้งานอื่นได้)

ก๊อปจากระบบจริง **เฉพาะส่วนอ่าน** — ไม่มีส่วน DB/ออเดอร์/ปิดบิล/UI ของคีออสก์ · ของเดิมไม่ถูกแก้
ถ้าแก้ของจริงทีหลัง ต้องก๊อปมาทับเองให้ตรงกัน

## สายการอ่าน (เรียงตามลำดับที่ทำงาน)
| ขั้น | ไฟล์ | ทำอะไร |
|---|---|---|
| 1. จับ QR จากกล้อง | `browser/qr-from-video.js` + `browser/jsQR.js` | อ่าน QR มุมสลิปจากเฟรมวิดีโอ (สลับภาพย่อ/ครอปกลาง) |
| 2. แยก QR | `shared/cf-slip.js` + `shared/cf-emv.js` | TLV → ธนาคารผู้โอน + เลขอ้างอิง + CRC (ไม่มียอดเงิน) |
| 3. OCR ภาพสลิป | `ocr-svc/server.py` + `ov_engine.py` | รับ path ภาพ → บรรทัดข้อความ (HTTP 127.0.0.1:5101 `/ocr`) · OpenVINO ~1 วิ/ใบ · สำรอง PaddleOCR |
| 4. ตีความข้อความ | `shared/cf-slip-rules.js` | ดึงยอด/วันเวลา/ผู้รับ เทียบออเดอร์ → verdict PASS/WARN/UNKNOWN |
| อ้างอิง | `queue/worker.reference.js` | วิธีเรียก `/ocr` + ลองพลิกภาพซ้ายขวา + เรียก `CFSlipRules.evaluate` (ผูก DB ของร้าน — ดูเป็นตัวอย่าง รันเดี่ยวไม่ได้) |
| ทดสอบ | `test/*.test.js` | `node --test test/` — slip-rules 35/35, slip 5/5 ผ่าน (slip.test ต้องมี `promptpay-qr`: `NODE_PATH=../../api/node_modules`) |

โมเดลอยู่ที่ `../models/base/onnx/` (det + rec + `th_keys.txt`) — `ov_engine.py` อ่านจาก `ocr-svc/onnx/` ต้องก๊อปไปวางที่นั่น

## ข้อควรรู้ตอนเอาไปใช้
- `server.py` อ่านได้เฉพาะไฟล์ใต้ `<ROOT>/data/slips` (และ `data/slip-dataset`) โดย ROOT = โฟลเดอร์แม่ของ `ocr-svc` — ปรับ `SLIP_DIR` ถ้าวางที่อื่น
- ติดตั้ง: `ocr-svc/setup-openvino.bat` (เร็ว) หรือ `setup.bat` (PaddleOCR) · ครั้งแรกของ OpenVINO ต้องมีเน็ตโหลดโมเดลตั้งต้นของ RapidOCR
- `shared/*.js` ใช้ได้ทั้ง Node และเบราว์เซอร์ (ไม่มี dependency นอก `cf-emv.js`)
- ส่วนปรับโฟกัส/แสงกล้อง (`tuneCamera`, `autoExposure`) ไม่ได้ก๊อปมา — อยู่ใน `app/js/cf-app.js` (ไม่ใช่ตัวอ่าน แต่ช่วยให้ภาพคม)
- ห้ามใส่สลิปจริงลงในโฟลเดอร์นี้
