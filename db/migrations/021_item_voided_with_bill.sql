-- ResFlow — แยกรายการที่ถูก VOID เพราะคืนเงิน/ยกเลิกทั้งบิล ออกจากรายการที่ถูกยกเลิกไว้ก่อนแล้ว
-- รายงานต้องนับของที่ขายไปแล้วของบิลที่คืนข้ามวัน/ข้ามรอบ ไว้ในวันที่ขาย
ALTER TABLE order_item ADD COLUMN IF NOT EXISTS void_with_bill boolean NOT NULL DEFAULT false;

-- บิลเก่าที่คืน/ยกเลิกหลังรับเงินแล้ว: แยกย้อนหลังไม่ได้ ถือว่าทุกรายการขายไปพร้อมบิล
UPDATE order_item i SET void_with_bill = true
  FROM cf_order o
 WHERE o.id = i.order_id AND o.status IN ('REFUNDED','VOIDED') AND o.paid_at IS NOT NULL AND i.item_status = 'VOID';
