-- ══════════════════════════════════════════════════════════════════
-- 010 · เครื่องพิมพ์ (ยกจาก cafeflow 003 · 004 · 006 · 007)
--   · ต่อได้ทั้ง LAN และ USB (USB = เสียบเครื่องที่รัน API หรือเสียบที่ตัวตู้)
--   · ความกว้างที่พิมพ์ได้จริง (จุด) — เครื่อง 180 dpi พิมพ์ได้แคบกว่า 203 dpi · NULL = ตามขนาดกระดาษ
--   · เครื่องพิมพ์ประจำคีออสก์ (บัตรคิว) — เครื่องที่ผูกตู้ไว้ไม่ถูกหยิบไปพิมพ์สลิปครัว/ใบเสร็จ
--   · แคชเชียร์ทิ้งงานพิมพ์ที่ไม่ต้องพิมพ์แล้วได้ (CANCELLED)
-- ══════════════════════════════════════════════════════════════════

ALTER TABLE device
    ADD COLUMN IF NOT EXISTS printer_conn text NOT NULL DEFAULT 'NETWORK'
        CHECK (printer_conn IN ('NETWORK','USB')),
    -- Windows: ชื่อเครื่องพิมพ์ตามที่ Windows เห็น · Linux: /dev/usb/lp0
    ADD COLUMN IF NOT EXISTS printer_usb  text,
    ADD COLUMN IF NOT EXISTS print_dots   integer
        CHECK (print_dots IS NULL OR (print_dots BETWEEN 200 AND 832 AND print_dots % 8 = 0)),
    ADD COLUMN IF NOT EXISTS serves_kiosk text REFERENCES device(id) ON DELETE SET NULL;

ALTER TABLE print_job DROP CONSTRAINT IF EXISTS print_job_status_check;
ALTER TABLE print_job ADD CONSTRAINT print_job_status_check
    CHECK (status IN ('QUEUED','PRINTING','DONE','FAILED','CANCELLED'));
