-- ══════════════════════════════════════════════════════════════════
-- 012 · หน้าร้าน (ยกจาก cafeflow 008 · 014 · 015 · 016)
--   · ผลที่แคชเชียร์ตัดสินสลิป — ใช้วัดความแม่นของการตรวจสลิป
--   · ลูกค้าที่คีออสก์เรียกพนักงาน
--   · หมายเหตุตอนปิดรอบ
--   · เรียกคิวซ้ำที่จอแสดงคิว
-- คอลัมน์ใหม่ติดไปกับ outbox ของตารางเดิมเอง ไม่ต้องแก้ trigger
-- ══════════════════════════════════════════════════════════════════

ALTER TABLE payment_slip ADD COLUMN IF NOT EXISTS review_outcome text
    CHECK (review_outcome IS NULL OR review_outcome IN ('CONFIRMED','REJECTED'));

ALTER TABLE cf_order
    ADD COLUMN IF NOT EXISTS help_at      timestamptz,
    ADD COLUMN IF NOT EXISTS help_reason  text,
    ADD COLUMN IF NOT EXISTS help_ack_at  timestamptz,
    ADD COLUMN IF NOT EXISTS help_ack_by  text,
    ADD COLUMN IF NOT EXISTS recall_at    timestamptz,
    ADD COLUMN IF NOT EXISTS recall_count integer NOT NULL DEFAULT 0;

ALTER TABLE shift ADD COLUMN IF NOT EXISTS close_note text;
