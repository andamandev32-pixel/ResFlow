"""สร้างไฟล์เสียงทั้งหมดแบบไม่เปิดหน้าต่าง ใช้การตั้งค่าเดียวกับ kiosk_voice_ui.py (settings.json)"""
import asyncio
import sys
from pathlib import Path

import voice_core as core


async def main():
    s = core.load_settings()
    out = Path(s['output_dir'])
    out.mkdir(parents=True, exist_ok=True)
    failed = []
    for name, kind, text in s['messages']:
        target = out / f'{core.safe_name(name)}.mp3'
        try:
            await core.build_file(kind, text, s['voice'], s['rate'], target, s.get('pitch', 0))
            print('Created:', target.name)
        except Exception as exc:
            failed.append(name)
            print('FAILED :', name, '-', exc)
    print('Audio folder:', out)
    return 1 if failed else 0


if __name__ == '__main__':
    try:
        sys.stdout.reconfigure(encoding='utf-8')
    except Exception:
        pass
    sys.exit(asyncio.run(main()))
