-- ══════════════════════════════════════════════════════════════════
-- 013 · กันข้อมูลเงินผิดรูป + ดัชนีที่ขาด (ยกจาก cafeflow 012)
-- ไม่บังคับ cf_order.shift_id NOT NULL แบบ cafeflow — บิลเปิดโต๊ะเปิดได้โดยไม่ผูกรอบ
-- ══════════════════════════════════════════════════════════════════

DO $$
DECLARE
    c record;
BEGIN
    FOR c IN SELECT * FROM (VALUES
        ('cf_order',   'ck_order_money',   'subtotal >= 0 AND discount >= 0 AND vat_amount >= 0 AND total >= 0'),
        ('order_item', 'ck_item_price',    'unit_price >= 0'),
        ('payment',    'ck_payment_money', 'amount >= 0 AND (received IS NULL OR received >= 0) AND (change_amount IS NULL OR change_amount >= 0)'),
        ('payment_qr', 'ck_qr_amount',     'amount > 0'),
        ('shift',      'ck_shift_money',   'opening_cash >= 0 AND (actual_cash IS NULL OR actual_cash >= 0)'),
        ('shift',      'ck_shift_closed',  'status <> ''CLOSED'' OR closed_at IS NOT NULL')
    ) AS t(tbl, name, expr)
    LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = c.name) THEN
            EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I CHECK (%s)', c.tbl, c.name, c.expr);
        END IF;
    END LOOP;
END $$;

CREATE INDEX IF NOT EXISTS ix_slip_order     ON payment_slip (order_id);
CREATE INDEX IF NOT EXISTS ix_session_expiry ON session (expires_at);
CREATE INDEX IF NOT EXISTS ix_change_at      ON change_log (at);
CREATE INDEX IF NOT EXISTS ix_qr_open_expiry ON payment_qr (expires_at) WHERE cancelled_at IS NULL;
