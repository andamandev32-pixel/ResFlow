"""ตรวจโมเดล ONNX ที่เทรนเสร็จ: โหลดได้ · ถอดข้อความจากภาพทดสอบได้ · วัดความแม่น (CER) กับ dataset/val.txt
ใช้:  python scripts/check_onnx.py models/onnx/th_rec_finetuned.onnx ../ocr-svc/onnx/th_keys.txt [dataset/val.txt]
รูปแบบ val.txt (เหมือน PaddleOCR rec):  images/xxx.png<TAB>ข้อความจริง
ต้อง pip install onnxruntime opencv-python numpy
"""
import os
import sys

import cv2
import numpy as np
import onnxruntime as ort


def load_keys(path):
    with open(path, encoding='utf-8') as f:
        keys = [l.rstrip('\n') for l in f]
    return ['blank'] + keys + [' ']          # CTC: index 0 = blank, ท้ายสุด = space (ตรง PaddleOCR)


def preprocess(img, h=48, w=320):
    r = h / img.shape[0]
    nw = min(w, max(1, int(img.shape[1] * r)))
    img = cv2.resize(img, (nw, h)).astype('float32') / 255.0
    img = (img - 0.5) / 0.5
    out = np.zeros((h, w, 3), 'float32')
    out[:, :nw] = img
    return out.transpose(2, 0, 1)[None]


def decode(logits, keys):
    idx = logits[0].argmax(-1)
    s, prev = [], 0
    for i in idx:
        if i != prev and i != 0:
            s.append(keys[i])
        prev = i
    return ''.join(s)


def edit_distance(a, b):
    d = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        p, d[0] = d[0], i
        for j, cb in enumerate(b, 1):
            p, d[j] = d[j], min(d[j] + 1, d[j - 1] + 1, p + (ca != cb))
    return d[-1]


def main():
    model, keys_path = sys.argv[1], sys.argv[2]
    val = sys.argv[3] if len(sys.argv) > 3 else None
    sess = ort.InferenceSession(model, providers=['CPUExecutionProvider'])
    inp = sess.get_inputs()[0]
    print('โหลดได้ · input', inp.name, inp.shape)
    keys = load_keys(keys_path)
    if not val:
        return
    base = os.path.dirname(os.path.abspath(val))
    errs = chars = exact = n = 0
    for line in open(val, encoding='utf-8'):
        if '\t' not in line:
            continue
        rel, gt = line.rstrip('\n').split('\t', 1)
        img = cv2.imread(os.path.join(base, rel))
        if img is None:
            continue
        pred = decode(sess.run(None, {inp.name: preprocess(img)})[0], keys)
        errs += edit_distance(pred, gt)
        chars += len(gt)
        exact += pred == gt
        n += 1
    print(f'ภาพ {n} · ถูกทั้งบรรทัด {exact / max(n, 1):.1%} · CER {errs / max(chars, 1):.2%}')


if __name__ == '__main__':
    main()
