-- ══════════════════════════════════════════════════════════════════
-- 011 · เมนู (ยกจาก cafeflow 010 · 013)
--   · เพดานจำนวนตัวเลือกของกลุ่มแบบหลายอย่าง
--   · คำอธิบายสินค้า · นับสต็อก · ต้นทุนต่อแบบเสิร์ฟ (แช่ต้นทุน ณ วันขายไว้ที่รายการ)
-- ══════════════════════════════════════════════════════════════════

ALTER TABLE modifier_group ADD COLUMN IF NOT EXISTS max_select integer
    CHECK (max_select IS NULL OR max_select >= 1);

ALTER TABLE product
    ADD COLUMN IF NOT EXISTS description_th text,
    ADD COLUMN IF NOT EXISTS description_en text,
    ADD COLUMN IF NOT EXISTS stock_qty integer CHECK (stock_qty IS NULL OR stock_qty >= 0);

ALTER TABLE product_price
    ADD COLUMN IF NOT EXISTS cost numeric(10,2) CHECK (cost IS NULL OR cost >= 0);

ALTER TABLE order_item
    ADD COLUMN IF NOT EXISTS unit_cost numeric(10,2) CHECK (unit_cost IS NULL OR unit_cost >= 0);
