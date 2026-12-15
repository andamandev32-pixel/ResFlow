-- 017 · รอบที่ลูกค้าสั่งผ่านใบ QR รอพนักงานรับก่อนเข้าครัวได้ (ค่าตั้ง qrOrderMode = CONFIRM)
-- SENT = เข้าครัวแล้ว (ทุกรอบเดิม + โหมดเข้าครัวทันที) · PENDING = รอพนักงานรับ · REJECTED = พนักงานปฏิเสธ
-- รอบ PENDING ยังไม่บวกยอดบิล ไม่ตัดสต็อก ไม่มีสถานะครัว (จึงไม่โผล่ KDS) — บวก/ตัด/ส่งครัวตอนกดรับ
ALTER TABLE order_round ADD COLUMN status text NOT NULL DEFAULT 'SENT'
    CHECK (status IN ('SENT', 'PENDING', 'REJECTED'));
ALTER TABLE order_round ADD COLUMN reject_reason text;
