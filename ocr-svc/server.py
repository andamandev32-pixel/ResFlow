"""
ResFlow — ตัวอ่านสลิป (OCR) รันในเครื่องแม่ข่ายสาขา ไม่ใช้เน็ต  (ยกมาจาก cafeflow/ocr-svc)
══════════════════════════════════════════════════════════════════
แยกเป็นโปรแกรม Python ต่างหาก เพราะ OCR ที่อ่านภาพถ่ายจอมือถือได้จริง (PaddleOCR)
มีแต่ฝั่ง Python — Tesseract อ่านภาพจากกล้องคีออสก์ได้ไม่ครบ

หน้าที่มีอย่างเดียว: รับ path ของภาพ → คืนบรรทัดข้อความที่อ่านได้
การตีความ (ยอด · วันเวลา · เลขอ้างอิง) อยู่ที่ shared/cf-slip-rules.js ฝั่ง Node

    POST /ocr    {"path": "D:/ResFlow/data/slips/2026-12-07/<ชื่อ>.jpg"}
              → {"lines": [{"text": "135.00", "score": 0.99}], "ms": 1900, "engine": "paddleocr"}
    GET  /health → {"ok": true, "engine": "paddleocr"}

ฟังเฉพาะ 127.0.0.1 · อ่านได้เฉพาะไฟล์ใน data/slips ของร้าน
ถ้าโปรแกรมนี้ไม่ได้เปิด api จะใช้ Tesseract ในตัวแทน (api/src/slip-ocr.js) — อ่านได้แย่กว่า
"""
import json
import os
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

# ห้ามไปเช็กโมเดลกับเน็ตตอนเปิด — ร้านอาจไม่มีเน็ต (โมเดลโหลดไว้แล้วตอนติดตั้ง)
os.environ.setdefault('PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK', 'True')

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
SLIP_DIR = os.path.normcase(os.path.join(ROOT, 'data', 'slips'))
PORT = int(os.environ.get('RF_OCR_PORT', '5102'))     # 5101 เป็นของ cafeflow
# openvino (.venv-ov · setup-openvino.bat) เร็วกว่า ~3 เท่า · paddle (.venv) ตัวสำรอง — ops/run-resflow.ps1 เลือกให้
ENGINE = 'openvino' if os.environ.get('RF_OCR_ENGINE', 'paddle').lower() == 'openvino' else 'paddleocr'

print(f'[ocr] กำลังโหลดโมเดล ({ENGINE})…', flush=True)
if ENGINE == 'openvino':
    import ov_engine  # noqa: E402
    OCR = ov_engine.create()
else:
    from paddleocr import PaddleOCR  # noqa: E402  (ต้องตั้ง env ก่อน import)
    # โมเดลตัวเล็ก: หาตำแหน่งตัวหนังสือ (mobile_det) + อ่านภาษาไทย (th mobile_rec)
    # ★ enable_mkldnn ต้องคู่กับ paddlepaddle 3.2.2 (requirements.txt) — 3.3.x พัง ห้ามอัปเกรดโดยไม่วัดใหม่
    OCR = PaddleOCR(
        lang='th',
        text_detection_model_name='PP-OCRv5_mobile_det',
        text_recognition_model_name='th_PP-OCRv5_mobile_rec',
        use_doc_orientation_classify=False,
        use_doc_unwarping=False,
        use_textline_orientation=False,
        enable_mkldnn=True,
    )
# โมเดลตัวเดียวทำงานพร้อมกันหลายงานไม่ได้ — ต่อคิวทีละใบ
LOCK = threading.Lock()


def read_lines(path):
    import cv2
    import numpy as np
    img = cv2.imdecode(np.fromfile(path, dtype=np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError('เปิดภาพไม่ได้')
    with LOCK:
        if ENGINE == 'openvino':
            return ov_engine.read_lines(OCR, img)
        res = OCR.predict(img)
    lines = []
    for r in res:
        for text, score in zip(r['rec_texts'], r['rec_scores']):
            if text and text.strip():
                lines.append({'text': text.strip(), 'score': round(float(score), 3)})
    return lines


class Handler(BaseHTTPRequestHandler):
    def _send(self, code, body):
        data = json.dumps(body, ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == '/health':
            return self._send(200, {'ok': True, 'engine': ENGINE})
        self._send(404, {'error': 'not found'})

    def do_POST(self):
        if self.path != '/ocr':
            return self._send(404, {'error': 'not found'})
        try:
            n = int(self.headers.get('Content-Length') or 0)
            body = json.loads(self.rfile.read(n) or b'{}')
            path = os.path.normcase(os.path.abspath(str(body.get('path') or '')))
            if not path.startswith(SLIP_DIR + os.sep) or not os.path.isfile(path):
                return self._send(400, {'error': 'ไม่พบไฟล์ภาพสลิป'})
            t = time.time()
            lines = read_lines(path)
            self._send(200, {'lines': lines, 'ms': int((time.time() - t) * 1000), 'engine': ENGINE})
        except Exception as e:  # ไม่ให้ภาพเสียใบเดียวทำโปรแกรมล่ม
            print('[ocr] error:', e, file=sys.stderr, flush=True)
            self._send(500, {'error': str(e)})

    def log_message(self, fmt, *args):  # ไม่พ่น log ทุก request
        pass


if __name__ == '__main__':
    # setup.bat เรียกด้วย --warmup: โหลดโมเดล (ดาวน์โหลดครั้งแรกตอนยังมีเน็ต) แล้วออกเลย
    if '--warmup' in sys.argv:
        print(f'[ocr] โมเดลพร้อมใช้แบบไม่ต้องมีเน็ตแล้ว ({ENGINE})', flush=True)
        sys.exit(0)
    srv = ThreadingHTTPServer(('127.0.0.1', PORT), Handler)
    print(f'[ocr] พร้อมที่ http://127.0.0.1:{PORT} ({ENGINE})', flush=True)
    srv.serve_forever()
