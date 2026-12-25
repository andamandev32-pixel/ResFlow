-- ResFlow — คืนเงินข้ามรอบ + เงินจากผู้ให้บริการที่จับคู่กับบิลไม่ได้
-- refund_shift_id: รอบที่คืนเงินจริง (เงินออกจากลิ้นชักรอบนี้) — รอบที่ขายไปแล้วยอดต้องไม่ขยับ
ALTER TABLE cf_order ADD COLUMN IF NOT EXISTS refund_shift_id text REFERENCES shift(id);
CREATE INDEX IF NOT EXISTS ix_order_refund_shift ON cf_order (refund_shift_id) WHERE refund_shift_id IS NOT NULL;

-- review_at: เงินเข้าแล้วแต่ปิดบิลให้เองไม่ได้ (บิลยกเลิก/จ่ายไปแล้ว/ยอดไม่ตรง) — ค้างไว้จนผู้จัดการจัดการ
ALTER TABLE payment_charge
    ADD COLUMN IF NOT EXISTS review_at          timestamptz,
    ADD COLUMN IF NOT EXISTS review_reason      text,
    ADD COLUMN IF NOT EXISTS review_resolved_at timestamptz,
    ADD COLUMN IF NOT EXISTS review_resolved_by text,
    ADD COLUMN IF NOT EXISTS review_note        text;
