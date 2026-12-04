# ocr-train — เทรนตัวอ่านสลิป + ส่งออก ONNX

โฟลเดอร์สำหรับ **เทรนต่อ (fine-tune) โมเดลอ่านสลิป** แล้วแปลงเป็น **ONNX** เพื่อใช้ใน `ocr-svc/`
(ตัวรันจริงของร้านใช้ `ocr-svc/onnx/*.onnx` ผ่าน OpenVINO — ดู `ocr-svc/ov_engine.py`)

> **สถานะใน ResFlow:** โฟลเดอร์นี้ยกมาจาก cafeflow เพื่อ "เก็บไว้เทรน/อ้างอิง" เท่านั้น
> ตัวอ่านสลิปที่รันจริงของ ResFlow คือ **Tesseract ในตัว api** (`api/src/slip-ocr.js` · ติดตั้งภาษาด้วย `npm run fetch-tessdata`)
> — **ไม่ต้องมีบริการ `ocr-svc` (พอร์ต 5101)** · จึงไม่ได้ยก `ocr-svc/` ตัวเต็ม (โมเดล ONNX ~13 MB / `.venv`) มา
> ซอร์สของบริการเดิมเก็บไว้ให้ดูใน `reader/ocr-svc/` · ถ้าวันหน้าจะใช้ตัวอ่านแบบ ONNX ค่อยย้ายไปไว้ที่ `ocr-svc/` ที่รากโปรเจกต์
> สิ่งที่ **ไม่ได้ยกมา** (ใหญ่/ไบนารี/ข้อมูลฝึก): `models/` (ONNX + Paddle inference ~28 MB) · `dataset/` — ดูหัวข้อ "ขั้นตอน" ว่าต้องวางอะไรเอง

## โครงสร้าง
| โฟลเดอร์/ไฟล์ | ใช้ทำอะไร |
|---|---|
| `dataset/raw_slips/` | สลิปจริงต้นฉบับที่เก็บมา (ไม่ขึ้น git — มีชื่อ/เลขบัญชีลูกค้า) |
| `dataset/images/` | ภาพบรรทัดข้อความที่ตัดแล้ว สำหรับเทรนตัวอ่าน (rec) |
| `dataset/train.txt`, `val.txt` | ป้ายกำกับ รูปแบบ `images/xxx.png<TAB>ข้อความจริง` |
| `configs/th_rec_finetune.yml` | ค่าเทรนของ PaddleOCR (ตัวอ่านภาษาไทย) |
| `models/checkpoints/` | ผลเทรน/โมเดล inference ของ Paddle |
| `models/onnx/` | ไฟล์ `.onnx` ที่แปลงแล้ว |
| `scripts/export_onnx.bat` | แปลง Paddle → ONNX ผ่าน Docker |
| `scripts/check_onnx.py` | ตรวจโหลด ONNX ได้ + วัด CER กับ `val.txt` |

## ขั้นตอน
1. เก็บสลิปใส่ `dataset/raw_slips/` แล้วตัดบรรทัด + พิมพ์ข้อความจริงลง `train.txt` / `val.txt` (แนะนำ val ~10–20%)
2. เทรนต่อด้วย PaddleOCR (venv แยก ไม่ปนกับ `ocr-svc/.venv`):
   `python tools/train.py -c configs/th_rec_finetune.yml -o Global.pretrained_model=<โมเดลตั้งต้น>`
3. export เป็น inference: `python tools/export_model.py -c configs/th_rec_finetune.yml -o Global.pretrained_model=models/checkpoints/th_rec_ft/best_accuracy Global.save_inference_dir=models/checkpoints/th_rec_inference`
4. แปลง ONNX: `scripts\export_onnx.bat th_rec_inference th_rec_finetuned`
5. ตรวจ: `python scripts/check_onnx.py models/onnx/th_rec_finetuned.onnx ../ocr-svc/onnx/th_keys.txt dataset/val.txt`
6. เทียบกับโมเดลเดิมด้วย `ops\tools\bench-ocr.bat` ก่อน ถ้าดีกว่าจริงค่อยคัดลอกไปแทน `ocr-svc/onnx/th_PP-OCRv5_mobile_rec.onnx` (สำรองของเดิมไว้)

## ข้อควรระวัง
- ชุดตัวอักษร `th_keys.txt` ต้องเหมือนเดิม ไม่งั้น `ocr-svc` ถอดข้อความเพี้ยน
- สลิปจริงและโมเดลที่เทรนจากสลิปห้ามขึ้น repo (ตั้ง `.gitignore` ไว้แล้ว)
- ร้านต้องขายได้โดยไม่พึ่งเน็ต: เทรน/แปลงทำบนเครื่อง dev เท่านั้น ตัวร้านรับแค่ไฟล์ `.onnx` สำเร็จรูป
