"""ส่วนกลางของ Kiosk Voice Kit: การตั้งค่า การสร้างเสียงพูด (Edge TTS) และเสียง Beep"""
import asyncio
import json
import math
import os
import struct
import subprocess
import wave
from pathlib import Path

KIT_DIR = Path(__file__).resolve().parent
SETTINGS_FILE = KIT_DIR / 'settings.json'
WAV2MP3 = KIT_DIR / 'wav2mp3.ps1'

VOICES = {
    'th-TH-PremwadeeNeural': 'เปรมวดี (หญิง)',
    'th-TH-NiwatNeural': 'นิวัฒน์ (ชาย)',
}

# ประเภทของแต่ละแถว
KINDS = {
    'speech': 'เสียงพูด',
    'beep_high': 'Beep ใส (ผ่าน)',
    'beep_low': 'Beep ต่ำ (ไม่ผ่าน)',
}

# เสียง Beep: ลำดับโน้ต (ความถี่ Hz, ความยาว วินาที), ช่วงเว้น, ฮาร์มอนิก (เท่า, ความดัง)
BEEPS = {
    # ติ๊ง-ติ๊ง ไล่ขึ้น เสียงใส
    'beep_high': {'tones': [(1568, 0.09), (2093, 0.14)], 'gap': 0.04,
                  'harmonics': [(2, 0.12)], 'decay': 18.0, 'volume': 0.55},
    # ปู้ด-ปู้ด ไล่ลง เสียงต่ำทึบ
    'beep_low': {'tones': [(392, 0.18), (294, 0.26)], 'gap': 0.06,
                 'harmonics': [(3, 0.30), (5, 0.12)], 'decay': 4.0, 'volume': 0.55},
}

DEFAULT_MESSAGES = [
    ['01_scan_qr', 'speech', 'กรุณาสแกนคิวอาร์โค้ดเพื่อชำระเงินค่ะ'],
    ['02_show_slip', 'speech', 'กรุณาหันหน้าจอมือถือที่แสดงสลิปเข้าหากล้องค่ะ'],
    ['03_slip_detected_pass', 'beep_high', 'เสียง Beep ใส ๆ เมื่อตรวจพบสลิป'],
    ['04_slip_detected_nopass', 'beep_low', 'เสียง Beep ต่ำ เมื่อสลิปไม่ผ่าน'],
    ['05_success', 'speech', 'ชำระเงินสำเร็จ รับใบเสร็จ ขอบคุณค่ะ'],
    ['06_retry', 'speech', 'กรุณาแสดงสลิปอีกครั้งค่ะ'],
    ['07_invalid_slip', 'speech', 'ไม่สามารถยืนยันการชำระเงินได้ กรุณาติดต่อแคชเชียร์ค่ะ'],
]

DEFAULT_SETTINGS = {
    'output_dir': str(KIT_DIR / 'audio'),
    'voice': 'th-TH-PremwadeeNeural',
    'rate': -15,   # ช้าลงเล็กน้อย
    'pitch': -4,   # Hz ค่าลบ = ทุ้มและนุ่มขึ้น
    'messages': DEFAULT_MESSAGES,
}


def load_settings():
    data = dict(DEFAULT_SETTINGS)
    if SETTINGS_FILE.exists():
        try:
            data.update(json.loads(SETTINGS_FILE.read_text(encoding='utf-8')))
        except (OSError, ValueError):
            pass
    rows = []
    for row in data['messages']:
        if len(row) == 2:  # รูปแบบเก่า [ชื่อ, ข้อความ]
            row = [row[0], 'speech', row[1]]
        if row[1] not in KINDS:
            row[1] = 'speech'
        rows.append(list(row[:3]))
    data['messages'] = rows
    return data


def save_settings(data):
    SETTINGS_FILE.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding='utf-8')


def safe_name(name):
    keep = ''.join(c for c in name.strip() if c.isalnum() or c in '-_')
    if keep.lower().endswith('mp3') and name.strip().lower().endswith('.mp3'):
        keep = keep[:-3]
    return keep or 'voice'


# ---------- เสียงพูด ----------
async def synthesize(text, voice, rate, out_path, pitch=0, attempts=5):
    """สร้าง MP3 จากข้อความ บริการ Edge TTS ตัดการเชื่อมต่อเป็นพัก ๆ จึงลองใหม่อัตโนมัติ
    เขียนลงไฟล์ชั่วคราวก่อน จึงไม่เหลือไฟล์ 0 ไบต์เมื่อสร้างไม่สำเร็จ"""
    import edge_tts

    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = out_path.with_suffix('.part')
    rate_str = f'{int(rate):+d}%'
    pitch_str = f'{int(pitch):+d}Hz'
    last_error = None
    for attempt in range(1, attempts + 1):
        try:
            await edge_tts.Communicate(text, voice, rate=rate_str, pitch=pitch_str).save(str(tmp))
            if tmp.stat().st_size == 0:
                raise RuntimeError('ได้ไฟล์ว่างจากบริการ')
            os.replace(tmp, out_path)
            return out_path
        except Exception as exc:  # บริการล้มได้หลายแบบ ลองใหม่ทุกแบบ
            last_error = exc
            if tmp.exists():
                tmp.unlink()
            if attempt < attempts:
                await asyncio.sleep(3 * attempt)  # รอ 3, 6, 9, 12 วินาที
    raise RuntimeError(f'{type(last_error).__name__}: {last_error}')


# ---------- เสียง Beep ----------
def beep_samples(kind, rate=44100):
    spec = BEEPS[kind]
    parts = [0.0] * int(rate * 0.03)  # เงียบหัวไฟล์เล็กน้อย
    peak = 1 + sum(a for _, a in spec['harmonics'])
    for i, (freq, dur) in enumerate(spec['tones']):
        n = int(rate * dur)
        attack = int(rate * 0.004)
        release = int(rate * 0.012)
        for k in range(n):
            t = k / rate
            v = math.sin(2 * math.pi * freq * t)
            for mult, amp in spec['harmonics']:
                v += amp * math.sin(2 * math.pi * freq * mult * t)
            env = math.exp(-spec['decay'] * t)
            if k < attack:
                env *= k / attack
            if k > n - release:
                env *= max(0.0, (n - k) / release)
            parts.append(spec['volume'] * v / peak * env)
        if i < len(spec['tones']) - 1:
            parts.extend([0.0] * int(rate * spec['gap']))
    parts.extend([0.0] * int(rate * 0.05))
    return parts


def write_wav(samples, path, rate=44100):
    with wave.open(str(path), 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(b''.join(struct.pack('<h', int(max(-1, min(1, s)) * 32767)) for s in samples))


def wav_to_mp3(wav_path, mp3_path):
    """แปลงด้วยตัวเข้ารหัส MP3 ที่มากับ Windows (Media Foundation) ไม่ต้องติดตั้งเพิ่ม"""
    flags = getattr(subprocess, 'CREATE_NO_WINDOW', 0)
    r = subprocess.run(
        ['powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', str(WAV2MP3),
         '-In', str(Path(wav_path).resolve()), '-Out', str(Path(mp3_path).resolve())],
        capture_output=True, text=True, creationflags=flags, timeout=120)
    if r.returncode != 0 or not Path(mp3_path).exists() or Path(mp3_path).stat().st_size == 0:
        raise RuntimeError('แปลงเป็น MP3 ไม่สำเร็จ: ' + (r.stderr or r.stdout).strip()[-300:])


def make_beep(kind, out_path):
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    wav = out_path.with_suffix('.tmp.wav')
    tmp = out_path.with_name(out_path.stem + '.part.mp3')
    try:
        write_wav(beep_samples(kind), wav)
        wav_to_mp3(wav, tmp)
        os.replace(tmp, out_path)
    finally:
        for f in (wav, tmp):
            if f.exists():
                f.unlink()
    return out_path


async def build_file(kind, text, voice, rate, out_path, pitch=0):
    """สร้างไฟล์หนึ่งแถวตามประเภท"""
    if kind == 'speech':
        return await synthesize(text, voice, rate, out_path, pitch)
    return await asyncio.to_thread(make_beep, kind, out_path)
