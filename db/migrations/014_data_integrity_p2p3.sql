-- 014 · กันข้อมูลผิดรูปของตาราง P2/P3 (รอบ · บรรทัดบิล · ตัวนับ · โต๊ะ · ใบเก็บเงิน)
-- ต่อจาก 013 ซึ่งครอบเฉพาะตารางที่ยกมาจาก cafeflow · เพิ่มเมื่อชื่อ constraint ยังไม่มี
-- NOT VALID แล้ว VALIDATE — ถ้ามีแถวเก่าผิด VALIDATE จะล้มพร้อมชื่อ constraint
-- ใบเก็บเงิน: สำเร็จต้องมีเวลาสำเร็จ (payments/index.js ตั้งคู่กันเสมอ)
DO $$
DECLARE
    c record;
BEGIN
    FOR c IN SELECT * FROM (VALUES
        ('order_round',    'ck_round_money',    'subtotal >= 0 AND round_no >= 1'),
        ('order_item',     'ck_item_line',      'round_no >= 1 AND line_no >= 1'),
        ('cf_order',       'ck_order_counters', 'reprint_count >= 0 AND recall_count >= 0'),
        ('table_session',  'ck_session_guests', 'guests IS NULL OR guests >= 0'),
        ('payment_charge', 'ck_charge_settled', 'status <> ''SUCCEEDED'' OR settled_at IS NOT NULL')
    ) AS t(tbl, name, expr)
    LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = c.name) THEN
            EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I CHECK (%s) NOT VALID', c.tbl, c.name, c.expr);
            EXECUTE format('ALTER TABLE %I VALIDATE CONSTRAINT %I', c.tbl, c.name);
        END IF;
    END LOOP;
END $$;
