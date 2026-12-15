-- คำอธิบายสินค้าและต้นทุนต่อแบบเสิร์ฟ (สาขามีคอลัมน์เหล่านี้อยู่แล้ว) · ช่วงเวลาขายมีใน 002 แล้ว
-- สต็อกไม่อยู่ที่นี่: เป็นจำนวนจริงของแต่ละสาขา ขายแล้วลดเอง ถ้าส่งจากส่วนกลางจะทับยอดคงเหลือ
ALTER TABLE hq_product ADD COLUMN description_th text, ADD COLUMN description_en text;
ALTER TABLE hq_price ADD COLUMN cost numeric(10,2) CHECK (cost IS NULL OR cost >= 0);
